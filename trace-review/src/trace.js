import { isId } from "./types.js";
export const traceLimits = { bytes: 1024 * 1024, tasks: 256, edges: 2048, events: 10000 };
const kinds = [
    'task.started', 'task.completed', 'task.failed', 'task.skipped',
    'approval.requested', 'approval.granted', 'approval.rejected',
    'agent.started', 'agent.completed', 'agent.failed', 'agent.event',
    'tool.started', 'tool.completed', 'tool.failed',
];
export class TraceFormatError extends Error {
}
function expect(ok, message) {
    if (!ok)
        throw new TraceFormatError(message);
}
function fields(value, keys, label) {
    expect(value && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), 'Expected only ' + keys.join(', ') + ' on ' + label + '.');
}
// The same parser is used in the CLI and in the static web app. Copy only public fields.
function validate(value) {
    fields(value, ['schema', 'status', 'tasks', 'events'], 'the trace');
    expect(value.schema === 'agentlab.trace.v1', 'Expected the agentlab.trace.v1 schema.');
    const status = value.status;
    expect(status === 'completed' || status === 'failed' || status === 'waiting', 'Unknown run status.');
    expect(Array.isArray(value.tasks) && value.tasks.length && value.tasks.length <= traceLimits.tasks, 'Use a plan with 1 to 256 tasks.');
    expect(Array.isArray(value.events) && value.events.length <= traceLimits.events, 'Expected up to 10,000 events.');
    const tasks = [], order = [];
    const remaining = new Map();
    const followers = new Map();
    let edges = 0;
    for (const [i, item] of value.tasks.entries()) {
        const label = 'task ' + (i + 1);
        fields(item, ['id', 'dependsOn', 'approval'], label);
        const { id, dependsOn, approval } = item;
        expect(isId(id) && !remaining.has(id), 'Invalid or duplicate ID on ' + label + '.');
        expect(typeof approval === 'boolean', 'Expected a boolean approval on ' + label + '.');
        expect(Array.isArray(dependsOn) && (edges += dependsOn.length) <= traceLimits.edges, 'Expected dependency arrays with up to 2,048 edges across the plan.');
        const parents = [...dependsOn];
        expect(parents.every(isId) && new Set(parents).size === parents.length, 'Invalid or duplicate dependency on ' + label + '.');
        const task = { id, dependsOn: parents, approval };
        tasks.push(task);
        remaining.set(id, parents.length);
        if (!parents.length)
            order.push(task);
        for (const parent of parents) {
            const list = followers.get(parent) ?? [];
            list.push(task);
            followers.set(parent, list);
        }
    }
    for (const key of followers.keys())
        expect(remaining.has(key), 'A dependency is missing from the plan.');
    for (const parent of order) {
        for (const task of followers.get(parent.id) ?? []) {
            const n = remaining.get(task.id) - 1;
            remaining.set(task.id, n);
            if (!n)
                order.push(task);
        }
    }
    expect(tasks.length === order.length, 'The task plan contains a cycle.');
    const events = [];
    for (const [i, item] of value.events.entries()) {
        const label = 'event ' + (i + 1);
        fields(item, ['taskId', 'event'], label);
        const { taskId, event } = item;
        expect(isId(taskId) && remaining.has(taskId), 'Unknown task at ' + label + '.');
        expect(typeof event === 'string' && kinds.some(name => name === event), 'Unknown event type at ' + label + '.');
        events.push({ taskId, event: event });
    }
    return { trace: { schema: 'agentlab.trace.v1', status, tasks, events }, order };
}
/** Export the declared plan and event order. Inputs, outputs, messages, times and run IDs stay local. */
export function exportTrace(tasks, run) {
    if (run.logs.some(row => row.runId !== run.id))
        throw new TraceFormatError('Mixed run IDs.');
    const { trace } = validate({
        schema: 'agentlab.trace.v1', status: run.status,
        tasks: tasks.map(({ id, dependsOn = [], approval = false }) => ({ id, dependsOn, approval })),
        events: run.logs.map(({ taskId, event }) => ({ taskId, event })),
    });
    expect(JSON.stringify(trace).length <= traceLimits.bytes, 'The trace exceeds 1 MiB.');
    return trace;
}
export function readTrace(input) {
    const limit = traceLimits.bytes;
    expect(input.length <= limit, 'Choose a trace up to 1 MiB.');
    if (typeof input === 'string') {
        expect(new TextEncoder().encode(input).length <= limit, 'Choose a trace up to 1 MiB.');
    }
    let parsed;
    try {
        const text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input);
        parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    }
    catch {
        throw new TraceFormatError('Expected one UTF-8 JSON object. Use --export to create a trace.');
    }
    return reviewTrace(parsed);
}
const blocked = (state) => state === 'rejected' || state === 'failed' || state === 'skipped';
/** Check scheduler-level order only. Parallel tasks need no total order between them. */
export function reviewTrace(value) {
    const { trace, order } = validate(value);
    const plan = new Map(trace.tasks.map(task => [task.id, task]));
    const state = new Map(trace.tasks.map(task => [task.id, 'pending']));
    const result = (issue) => ({ trace, valid: !issue, states: Object.fromEntries(state), issue });
    // A resume can supply decisions for several waiting tasks before dispatch starts again.
    let deciding = false;
    for (const [index, row] of trace.events.entries()) {
        const { taskId, event } = row;
        const task = plan.get(taskId);
        const before = state.get(taskId);
        const fail = (code, message, blockedBy) => result({ at: index + 1, taskId, code, message, ...(blockedBy ? { blockedBy } : {}) });
        const transition = () => fail('transition', taskId + ' is ' + before + ' and cannot emit ' + event + '.');
        const decision = event === 'approval.granted' || event === 'approval.rejected';
        if (decision && !deciding && before === 'waiting') {
            const active = order.find(job => {
                const status = state.get(job.id);
                return status === 'running' || status === 'approved' || (status === 'pending'
                    && (job.dependsOn.every(id => state.get(id) === 'completed')
                        || job.dependsOn.some(id => blocked(state.get(id)))));
            });
            if (active)
                return fail('approval', taskId + ' received a decision before dispatch paused for review.', active.id);
        }
        deciding = decision;
        if (event === 'task.skipped') {
            if (before !== 'pending')
                return transition();
            if (!task.dependsOn.some(id => blocked(state.get(id)))) {
                return fail('skip', taskId + ' has no failed, rejected or skipped dependency.');
            }
            state.set(taskId, 'skipped');
        }
        else if (event === 'task.started' || event === 'approval.requested') {
            const missing = task.dependsOn.find(id => state.get(id) !== 'completed');
            if (missing) {
                const action = event === 'task.started' ? 'started' : 'requested approval';
                return fail('dependency', taskId + ' ' + action + ' before ' + missing + ' completed.', missing);
            }
            if (event === 'approval.requested') {
                if (!task.approval)
                    return fail('approval', taskId + ' has no approval step in the plan.');
                if (before !== 'pending')
                    return transition();
                state.set(taskId, 'waiting');
            }
            else {
                if (task.approval && (before === 'pending' || before === 'waiting')) {
                    return fail('approval', taskId + ' started without a recorded approval.');
                }
                if (before !== (task.approval ? 'approved' : 'pending'))
                    return transition();
                state.set(taskId, 'running');
            }
        }
        else if (decision) {
            if (before !== 'waiting')
                return fail('approval', taskId + ' has no pending approval request.');
            state.set(taskId, event === 'approval.granted' ? 'approved' : 'rejected');
        }
        else {
            // Executors can emit different agent/tool details. All of them must stay inside the task.
            if (before !== 'running')
                return transition();
            if (event === 'task.completed')
                state.set(taskId, 'completed');
            if (event === 'task.failed')
                state.set(taskId, 'failed');
        }
    }
    const deferred = new Set();
    for (const task of order) {
        const current = state.get(task.id);
        if (current === 'waiting')
            deferred.add(task.id);
        if (current === 'pending' && task.dependsOn.some(id => deferred.has(id))
            && !task.dependsOn.some(id => blocked(state.get(id)))) {
            deferred.add(task.id);
            continue;
        }
        if (current === 'pending' || current === 'running' || current === 'approved') {
            return result({ at: null, taskId: task.id, code: 'unfinished',
                message: task.id + ' is still ' + current + ' at the end of the trace.' });
        }
    }
    const outcome = deferred.size ? 'waiting' : [...state.values()].some(blocked) ? 'failed' : 'completed';
    if (outcome !== trace.status)
        return result({ at: null, taskId: null, code: 'outcome',
            message: 'The events imply ' + outcome + ', but the file declares ' + trace.status + '.' });
    return result(null);
}
