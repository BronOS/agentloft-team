// Words: what a command's arguments may be, and how a value is shown on one line.

/** A refusal the caller reads: exit 1 with these words. */
export class Refusal extends Error {}

// Control, bidi and invisible characters: text that could draw on a terminal or hide from the person.
// deno-lint-ignore no-control-regex -- control characters are what it looks for
const HIDDEN = /[\x00-\x1f\x7f-\x9f\u{ad}\u{61c}\u{180e}\u{200b}-\u{200f}\u{2028}-\u{202e}\u{2060}-\u{206f}\u{feff}]/u

export const oneLine = (s) => String(s).replace(new RegExp(HIDDEN.source, 'gu'), ' ').replace(/ +/g, ' ').trim()

/** One visible line of at most `max` characters. */
export function line(what, text, max) {
  const t = String(text ?? '').trim()
  if (t === '') throw new Refusal(`give ${what}`)
  if ([...t].length > max) throw new Refusal(`${what} is one line of at most ${max} characters`)
  if (HIDDEN.test(t)) throw new Refusal(`${what} is one line of plain text`)
  return t
}

/** `--name value` options and the words left; `flags` take no value and `--` ends the options. */
export function parse(argv, valued = [], flags = []) {
  const words = []
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') {
      words.push(...argv.slice(i + 1))
      break
    }
    if (!a.startsWith('--')) {
      words.push(a)
      continue
    }
    const eq = a.indexOf('=')
    const name = eq < 0 ? a.slice(2) : a.slice(2, eq)
    if (name in opts) throw new Refusal(`--${name} is given twice`)
    if (flags.includes(name)) {
      if (eq >= 0) throw new Refusal(`--${name} takes no value`)
      opts[name] = true
    } else if (!valued.includes(name)) throw new Refusal(`unknown option --${name} (aloft team help)`)
    else if (eq >= 0) opts[name] = a.slice(eq + 1)
    else if (i + 1 < argv.length) opts[name] = argv[++i]
    else throw new Refusal(`--${name} needs a value`)
  }
  return { words, opts }
}

/** The most bytes the send gate takes in one text. */
export const GATE_BYTES = 64 * 1024

/** A kickoff's text from stdin: UTF-8, not empty, nothing hidden in it. */
export function kickoffText(stdin) {
  if (!stdin) throw new Refusal('give the kickoff on stdin: aloft --stdin team hire <name> --agent <id> < kickoff.md')
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(stdin).replace(/\r\n/g, '\n').trim()
  } catch {
    throw new Refusal('the kickoff is not UTF-8 text')
  }
  if (text === '') throw new Refusal('the kickoff is empty')
  // The two joiners are in emoji and in several scripts' ordinary words.
  if (HIDDEN.test(text.replace(/[\n\t\u200c\u200d]/g, ''))) throw new Refusal('the kickoff holds a control or an invisible character')
  return text
}

/** What a new member is told: who it is, then its kickoff. */
export function prompt({ title, name, lead, by, agent, coordinator }, kickoff) {
  const head = [
    `You are "${name}", ${coordinator ? 'a coordinator' : 'a member'} of the team "${title}", in an agentloft room. "${lead}" leads it${by === lead ? ' and hired you' : `; "${by}" hired you`}.`,
    `Talk to the others with aloft room (your room skill has the commands): aloft room send ${by} "<text>".`,
  ]
  if (agent === 'claude') head.push('First run: aloft team session "$CLAUDE_CODE_SESSION_ID" (it records your session for the team).')
  const text = `${head.join('\n')}\nYour kickoff:\n\n${kickoff}`
  const bytes = new TextEncoder().encode(text).length
  if (bytes > GATE_BYTES) throw new Refusal(`the kickoff is too long: ${bytes} bytes with its header, and at most ${GATE_BYTES} can be typed`)
  return text
}

/** A title as a folder's name. */
export const slug = (title) =>
  title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'team'
