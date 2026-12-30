export function greet(name) {
  const person = name?.trim() || 'World'
  return 'Hello, ' + person + '!'
}
