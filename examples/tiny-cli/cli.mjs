import { greet } from './greet.mjs'

export function run(args) {
  const commands = new Map([['greet', greet]])
  const [command, name] = args
  const handler = commands.get(command)
  if (!handler) throw new Error('Expected the greet command')
  return handler(name)
}

if (import.meta.main) console.log(run(process.argv.slice(2)))
