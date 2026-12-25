import { readFile } from 'node:fs/promises'

// pixi-spine 4.0.6 nests the entire rotation calculation under two tangent
// checks in both 3.x runtimes. Remove the extra guard so chain and chainScale
// reach their own branches, as they do in the 4.1 runtime.
export const spinePathFix = {
  name: 'spine-3-path-rotation',
  setup(build) {
    const filter = /@pixi-spine[\\/]runtime-3\.[78][\\/]lib[\\/]core[\\/]PathConstraint\.mjs$/
    build.onLoad({ filter }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      const contents = source.replace(/if \(tangents\)\s+if \(tangents\)/, 'if (tangents)')
      return { contents, loader: 'js' }
    })
  }
}
