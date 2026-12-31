// Draws the activity banner: node scripts/activity.mjs <login> <snake.svg> <out.svg>
import { readFileSync, writeFileSync } from 'node:fs'

const [login, snakeFile, out] = process.argv.slice(2)
const here = new URL('.', import.meta.url)
const glyphs = JSON.parse(readFileSync(new URL('glyphs.json', here)))
const ground = readFileSync(new URL('../img/activity.png', here)).toString('base64')

async function github(path, body) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
    body: body && JSON.stringify(body),
  })
  const json = await response.json()
  if (!response.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json))
  return json
}

const { data: { user } } = await github('graphql', {
  variables: { login },
  query: `query($login: String!) { user(login: $login) {
    repositoriesContributedTo(privacy: PUBLIC, contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]) { totalCount }
    contributionsCollection { contributionYears }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) { nodes {
      stargazerCount
      languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
    } }
  } }`,
})
const count = async (path) => (await github(path)).total_count
const commits = await count(`search/commits?per_page=1&q=author:${login}+is:public`)
const pullRequests = await count(`search/issues?per_page=1&q=author:${login}+type:pr+is:public`)
const issues = await count(`search/issues?per_page=1&q=author:${login}+type:issue+is:public`)

const years = await Promise.all(user.contributionsCollection.contributionYears.map(year => github('graphql', {
  variables: { login, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` },
  query: `query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) {
    contributionsCollection(from: $from, to: $to) { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } }
  } }`,
})))
const calendars = years.map(y => y.data.user.contributionsCollection.contributionCalendar)
const today = new Date().toISOString().slice(0, 10)
const days = calendars.flatMap(c => c.weeks.flatMap(w => w.contributionDays)).filter(d => d.date <= today).sort((a, b) => a.date.localeCompare(b.date))
let run = 0, current = 0, longest = 0
for (const day of days) {
  run = day.contributionCount ? run + 1 : 0
  longest = Math.max(longest, run)
  // A day that is not over yet does not break the streak.
  if (run || day.date !== today) current = run
}

const sizes = {}
for (const { node, size } of user.repositories.nodes.flatMap(r => r.languages.edges)) sizes[node.name] = (sizes[node.name] ?? 0) + size
const total = Object.values(sizes).reduce((a, b) => a + b, 0)
const languages = Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, size]) => [name, size / total])

const width = (font, string, size) => [...string].reduce((x, c) => x + glyphs[font][c][0] * size, 0)
function write(font, string, x, y, size) {
  let svg = ''
  for (const c of string) {
    const [advance, path] = glyphs[font][c]
    if (path) svg += `<path transform="translate(${x.toFixed(1)} ${y}) scale(${size / 100})" d="${path}"/>`
    x += advance * size
  }
  return svg
}

// Same order as the labels drawn on img/activity.png.
const numbers = [
  user.repositories.nodes.reduce((sum, r) => sum + r.stargazerCount, 0), commits, pullRequests, issues,
  calendars.reduce((sum, c) => sum + c.totalContributions, 0), user.repositoriesContributedTo.totalCount, current, longest,
]
let ink = numbers.map((n, i) => write('dots', String(n), 38 + i % 4 * 192, 88 + (i >> 2) * 120, 50)).join('')
languages.forEach(([name, share], i) => {
  const x = 38 + i % 2 * 392, y = 306 + (i >> 1) * 64, percent = `${(share * 100).toFixed(1)}%`
  ink += write('text', name, x, y, 24) + write('text', percent, x + 362 - width('text', percent, 24), y, 24)
  for (let k = 0; k < 40; k++) ink += `<circle cx="${x + 4 + k * 9.08}" cy="${y + 18}" r="${k < Math.max(1, Math.round(share * 40)) ? 3.6 : 1.2}" fill="#ee9bf5"/>`
})

const colours = { cb: 'none', cs: '#f7e6fa', ce: '#3a2546', c0: '#3a2546', c1: '#75507f', c2: '#a06ca9', c3: '#c884d0', c4: '#ee9bf5' }
const snake = readFileSync(snakeFile, 'utf8')
  .replace(/:root\{[^}]*\}/, `:root{${Object.entries(colours).map(([k, v]) => `--${k}:${v}`).join(';')}}`)
  .replace(/width="\d+" height="\d+"/, 'x="24" y="496" width="782" height="171"')

writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 830 690" width="830" height="690"><image href="data:image/png;base64,${ground}" width="830" height="690"/><g fill="#f7e6fa">${ink}</g>${snake}</svg>`)
console.log({ numbers: numbers.join(' '), languages })
