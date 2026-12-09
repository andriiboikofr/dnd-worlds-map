// Excalidraw refuses to zoom out below 10% and has no setting for it. A Miro board can be
// 40 000 units wide, which needs about 3% to be seen whole, so the limit is lowered here.
// Runs after every install (see "postinstall" in package.json). A dev server that was already
// running keeps its cached copy: restart it once with `npm run dev -- --force`.
// shortcut: edits the installed package in place; when Excalidraw is upgraded and this fails,
// look for the new spelling of MIN_ZOOM in its dist folder, or drop this if it became an option.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const MIN = '0.01'
const dist = 'node_modules/@excalidraw/excalidraw/dist'
const builds = [
  ['dev', /(var MIN_ZOOM = )0?\.\d+;/, `$1${MIN};`],
  // minified: MIN_ZOOM and MAX_ZOOM are declared side by side as `a=.1,b=30,`
  ['prod', /([\w$]+=)0?\.\d+(,[\w$]+=30,)/, `$1${MIN}$2`],
]

for (const [build, find, put] of builds) {
  let done = 0
  for (const name of readdirSync(`${dist}/${build}`).filter((f) => f.endsWith('.js'))) {
    const file = `${dist}/${build}/${name}`
    const code = readFileSync(file, 'utf8')
    const hits = code.match(new RegExp(find, 'g'))?.length ?? 0
    if (!hits) continue
    if (hits > 1) throw new Error(`patch-zoom: ${file} matches ${hits} times, expected one`)
    writeFileSync(file, code.replace(find, put))
    done++
  }
  if (done !== 1) throw new Error(`patch-zoom: expected to patch one file in dist/${build}, patched ${done}`)
}
console.log(`patch-zoom: minimum zoom is now ${Number(MIN) * 100}%`)
