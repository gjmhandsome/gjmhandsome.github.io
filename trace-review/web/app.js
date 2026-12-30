import { readTrace, reviewTrace, traceLimits, TraceFormatError } from "../src/trace.js";
const examples = {
    approved: 'Both lookups finish before event 13. The editor starts after the decision at event 14.',
    serial: 'One lookup runs at a time. The same approval rule holds. Compare this run with Approved in Spanfold.',
    reordered: 'The tools lookup finishes first. Both lookups still finish before the request at event 13.',
    rejected: 'The reviewer declined at event 14. The editor never started. AgentLab records the run as failed.',
    early: 'In this altered sample, guide requests approval at event 12. The tools task finishes one event later.',
};
const descriptions = {
    'task.started': 'The scheduler started the task.',
    'task.completed': 'The task finished successfully.',
    'task.failed': 'The task failed. Dependent tasks must be skipped.',
    'task.skipped': 'A dependency did not succeed.',
    'approval.requested': 'The task needs a decision before it can start.',
    'approval.granted': 'The reviewer approved the task. Work can now start.',
    'approval.rejected': 'The reviewer declined. This task cannot start.',
    'tool.started': 'A tool call started.',
    'tool.completed': 'A tool call returned.',
    'tool.failed': 'The tool call failed.',
    'agent.started': 'The agent started work.',
    'agent.completed': 'The agent returned a result.',
    'agent.failed': 'The agent reported a failure.',
    'agent.event': 'The agent logged a custom event. Its contents were omitted.',
};
const byId = (id) => document.getElementById(id);
const button = (id) => byId(id);
const node = (tag, label = '', className = '') => {
    const item = document.createElement(tag);
    item.textContent = label;
    item.className = className;
    return item;
};
const pad = (position) => String(position).padStart(2, '0');
const pageSize = 8;
const tracks = byId('tracks');
const filter = byId('filter');
const only = byId('only');
const dialog = byId('load');
const pasted = byId('pasted');
const file = byId('file');
function save(name, value) {
    const link = node('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(value) + '\n'], { type: 'application/json' }));
    link.download = name + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export function boot(samples) {
    let report, selected = 0, page = 0, visible = [], first = 0;
    let example = null;
    const outcomes = new Map();
    const switches = [...document.querySelectorAll('[data-sample]')];
    const issueAt = (index) => report.issue?.at === index + 1;
    function verdict() {
        const { valid, trace, issue } = report;
        const declined = Object.values(report.states).includes('rejected');
        const status = trace.status === 'failed' && declined && !Object.values(report.states).includes('failed')
            ? 'approval rejected' : 'run ' + trace.status;
        byId('verdict').classList.toggle('invalid', !valid);
        byId('headline').textContent = valid ? 'Order valid · ' + status
            : (issue.code === 'dependency' ? 'Dependency violation' : 'Invalid order')
                + (issue.at ? ' at event ' + issue.at : ' at the end of the trace');
        byId('description').textContent = example ? examples[example] : issue?.message
            ?? 'All recorded transitions agree with the supplied task plan and run status.';
        button('jump').hidden = !issue?.at;
        button('jump').textContent = example === 'early' ? 'Compare valid run →' : 'Show issue';
        for (const control of switches)
            control.setAttribute('aria-pressed', String(example === control.dataset.sample));
        const timing = byId('timing');
        timing.hidden = example !== 'approved' && example !== 'serial';
        if (timing.hidden)
            timing.removeAttribute('href');
        else
            timing.href = 'https://gjmhandsome.github.io/spanfold/#agentlab-' + (example === 'serial' ? 'serial' : 'parallel');
    }
    function diagram() {
        const { events, tasks } = report.trace;
        const label = tracks.clientWidth > 500 ? 90 : 64;
        const columns = Math.min(events.length, Math.max(1, Math.floor((tracks.clientWidth - label) / (events.length > 999 ? 45 : 32))));
        const end = Math.min(events.length, first + columns);
        if (first < 0 || selected < first || selected >= end || end - first < columns || first > events.length - columns) {
            first = Math.max(0, Math.min(selected - Math.floor(columns / 2), events.length - columns));
        }
        const slice = events.slice(first, first + columns);
        const active = new Set(slice.map(row => row.taskId));
        const lanes = tasks.filter(task => active.has(task.id)).map(task => task.id);
        tracks.replaceChildren();
        byId('stats').textContent = tasks.length + (tasks.length === 1 ? ' task' : ' tasks') + ' · '
            + (columns === events.length ? events.length + ' events' : 'events ' + (first + 1) + '–' + (first + columns));
        if (!events.length) {
            tracks.append(node('p', 'No events recorded.', 'muted'));
            return;
        }
        const position = selected - first + 2;
        tracks.style.setProperty('--label', label + 'px');
        tracks.style.setProperty('--n', String(columns));
        tracks.style.setProperty('--end', String(lanes.length + 2));
        tracks.style.setProperty('--selected', String(position));
        tracks.append(node('span', '', 'band' + (issueAt(selected) ? ' bad' : '')));
        const corner = node('span');
        corner.style.gridArea = '1 / 1';
        tracks.append(corner);
        lanes.forEach((id, i) => {
            const title = node('span', id, 'taskname' + (events[selected]?.taskId === id ? ' current' : ''));
            title.title = id;
            title.style.gridArea = String(i + 2) + ' / 1';
            const rail = node('span', '', 'rail');
            rail.style.setProperty('--lane', String(i + 2));
            tracks.append(title, rail);
        });
        slice.forEach(({ taskId, event }, i) => {
            const index = first + i;
            const active = index === selected;
            const column = node('span', pad(index + 1), 'column' + (active ? ' current' : '') + (issueAt(index) ? ' bad' : ''));
            column.style.gridArea = '1 / ' + (i + 2);
            column.setAttribute('aria-hidden', 'true');
            const point = node('button', '', 'point');
            point.style.setProperty('--lane', String(lanes.indexOf(taskId) + 2));
            point.style.setProperty('--col', String(i + 2));
            point.title = 'Event ' + (index + 1) + ' · ' + taskId + ' · ' + event + (issueAt(index) ? ' · violation' : '');
            point.setAttribute('aria-label', point.title);
            point.setAttribute('aria-pressed', String(active));
            point.tabIndex = active ? 0 : -1;
            point.append(node('i', '', 'shape ' + (issueAt(index) ? 'issue' : event.split('.')[0])));
            point.onclick = () => select(index, 'chart');
            tracks.append(column, point);
        });
    }
    function explanation(row, index) {
        if (issueAt(index))
            return report.issue.message;
        if (report.issue?.at && index >= report.issue.at)
            return 'Recorded after the first violation. Unchecked.';
        return descriptions[row.event];
    }
    function inspector() {
        const { trace, issue } = report;
        const row = trace.events[selected];
        const id = row?.taskId ?? issue?.taskId;
        const task = trace.tasks.find(t => t.id === id);
        const panel = byId('inspector');
        panel.classList.toggle('bad', issueAt(selected));
        byId('index').textContent = row ? 'EVENT ' + pad(selected + 1) + '  /  ' + id : 'END OF TRACE';
        byId('kind').textContent = row?.event ?? 'Empty event log';
        byId('summary').textContent = row ? explanation(row, selected) : issue?.message ?? '';
        const parents = byId('parents');
        parents.replaceChildren(node('strong', 'Dependencies at this event'));
        if (!task?.dependsOn.length)
            parents.append(node('div', 'No prerequisites', 'parent'));
        for (const id of task?.dependsOn ?? []) {
            const at = outcomes.get(id);
            const done = at !== undefined && at < selected;
            const outcome = at === undefined ? '' : trace.events[at].event.split('.')[1];
            const status = at === undefined ? 'No terminal event' :
                (done ? outcome[0].toUpperCase() + outcome.slice(1) + ' at ' : 'Still open until ') + '#' + (at + 1);
            const link = at === undefined ? node('div') : node('button');
            link.className = 'parent' + (done && trace.events[at].event === 'task.completed' ? '' : ' pending');
            link.append(node('span', id), node('span', status));
            if (at !== undefined)
                link.onclick = () => select(at, 'chart');
            parents.append(link);
        }
    }
    function log() {
        const rows = byId('rows');
        rows.replaceChildren();
        const start = page * pageSize;
        const indices = visible.slice(start, start + pageSize);
        for (const index of indices) {
            const row = report.trace.events[index];
            const item = node('button', '', 'row' + (issueAt(index) ? ' bad' : ''));
            item.setAttribute('aria-pressed', String(index === selected));
            item.append(...[pad(index + 1), row.taskId, row.event, explanation(row, index)].map(text => node('span', text)));
            item.onclick = () => {
                select(index, 'chart');
                byId('map').scrollIntoView({ block: 'nearest' });
            };
            rows.append(item);
        }
        if (!indices.length)
            rows.append(node('p', 'No events match these filters.', 'pad muted'));
        byId('range').textContent = indices.length ? (start + 1) + '–' + (start + indices.length) + ' of ' + visible.length : '0 events';
        button('back').disabled = page === 0;
        button('forward').disabled = start + indices.length >= visible.length;
    }
    function matches() {
        visible = [];
        report.trace.events.forEach((event, i) => {
            if (filter.value && event.taskId !== filter.value)
                return;
            if (!only.checked || event.event.startsWith('approval.'))
                visible.push(i);
        });
        page = 0;
        log();
    }
    function select(index, focus) {
        const count = report.trace.events.length;
        selected = Math.max(0, Math.min(count - 1, index));
        button('previous').disabled = !selected;
        button('next').disabled = selected + 1 >= count;
        byId('counter').textContent = (count ? selected + 1 : 0) + ' / ' + count;
        const at = visible.indexOf(selected);
        if (at >= 0)
            page = Math.floor(at / pageSize);
        diagram();
        inspector();
        log();
        if (focus)
            tracks.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
    }
    function open(review, name) {
        report = review;
        example = name;
        first = 0;
        const { trace, issue } = report;
        outcomes.clear();
        for (const [index, row] of trace.events.entries()) {
            if (['task.completed', 'task.failed', 'task.skipped', 'approval.rejected'].includes(row.event)
                && !outcomes.has(row.taskId))
                outcomes.set(row.taskId, index);
        }
        filter.replaceChildren(new Option('All tasks', ''), ...trace.tasks.map(t => new Option(t.id, t.id)));
        only.checked = false;
        matches();
        verdict();
        const request = trace.events.findIndex(e => e.event === 'approval.requested');
        const index = issue || name === 'rejected' || request < 0 ? trace.events.length - 1 : request;
        select(issue?.at ? issue.at - 1 : index);
    }
    function sample(key) {
        open(reviewTrace(samples[key]), key);
        if (location.hash !== '#' + key)
            history.replaceState(null, '', '#' + key);
    }
    const fromUrl = () => {
        const hash = location.hash.slice(1);
        sample(Object.hasOwn(examples, hash) ? hash : 'early');
    };
    for (const control of switches)
        control.onclick = () => sample(control.dataset.sample);
    button('previous').onclick = () => select(selected - 1);
    button('next').onclick = () => select(selected + 1);
    button('jump').onclick = () => {
        if (example === 'early') {
            sample('approved');
            switches[0].focus();
        }
        else if (report.issue?.at) {
            select(report.issue.at - 1, 'chart');
            byId('map').scrollIntoView({ block: 'nearest' });
        }
    };
    tracks.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
            return;
        event.preventDefault();
        if (event.key === 'Home')
            select(0, 'chart');
        else if (event.key === 'End')
            select(report.trace.events.length - 1, 'chart');
        else
            select(selected + (event.key === 'ArrowLeft' ? -1 : 1), 'chart');
    };
    filter.onchange = only.onchange = matches;
    button('back').onclick = () => { page--; log(); };
    button('forward').onclick = () => { page++; log(); };
    button('saveTrace').onclick = () => save('agentlab-order', report.trace);
    button('saveReport').onclick = () => save('agentlab-review', {
        valid: report.valid, status: report.trace.status, events: report.trace.events.length,
        states: report.states, issue: report.issue,
    });
    button('help').onclick = () => byId('guide').showModal();
    for (const close of document.querySelectorAll('.close'))
        close.onclick = () => close.closest('dialog').close();
    button('import').onclick = () => dialog.showModal();
    let attempt = 0;
    dialog.onclose = () => {
        attempt++;
        pasted.value = file.value = byId('error').textContent = '';
        byId('drop').classList.remove('drag');
    };
    async function load(input) {
        const current = ++attempt;
        try {
            if (typeof input !== 'string' && input.size > traceLimits.bytes)
                throw new TraceFormatError('Choose a trace up to 1 MiB.');
            const content = typeof input === 'string' ? input : new Uint8Array(await input.arrayBuffer());
            if (attempt !== current || !dialog.open)
                return;
            const review = readTrace(content);
            pasted.value = '';
            dialog.close();
            history.replaceState(null, '', location.pathname + location.search);
            open(review, null);
            byId('review').focus();
        }
        catch (error) {
            if (attempt === current)
                byId('error').textContent = error instanceof TraceFormatError ? error.message : 'Could not open this file.';
        }
        finally {
            file.value = '';
        }
    }
    button('apply').onclick = () => load(pasted.value);
    file.onchange = () => { if (file.files?.[0])
        void load(file.files[0]); };
    const drop = byId('drop');
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('drag'); };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = e => {
        e.preventDefault();
        drop.classList.remove('drag');
        const files = e.dataTransfer?.files;
        if (files?.length === 1)
            void load(files[0]);
        else
            byId('error').textContent = 'Drop a single JSON file.';
    };
    window.addEventListener('hashchange', () => {
        if (Object.hasOwn(examples, location.hash.slice(1)))
            fromUrl();
    });
    fromUrl();
    let lastWidth = 0;
    new ResizeObserver(() => {
        if (lastWidth === tracks.clientWidth)
            return;
        lastWidth = tracks.clientWidth;
        const focus = tracks.contains(document.activeElement);
        first = -1;
        if (focus)
            select(selected, 'chart');
        else
            diagram();
    }).observe(tracks);
}
