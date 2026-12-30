/** Public IDs appear in execution logs. Use short labels, never user input. */
export function isId(value) {
    return typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value);
}
