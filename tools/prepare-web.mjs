import { cp, mkdir, rm } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const output = new URL('www/', root)
await rm(output, { recursive: true, force: true })
await mkdir(output)
for (const name of ['index.html', 'src', 'sw.js']) {
  await cp(new URL(name, root), new URL(name, output), { recursive: true })
}
