// Run with Node on macOS after rebuilding couch_84.glb. Only recompress
// the three embedded JPEGs. Preserve all vertex streams and primitive IDs.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const models = new URL('../public/models/', import.meta.url)
const src = readFileSync(new URL('couch_84.glb', models))
const jsonEnd = 20 + src.readUInt32LE(12)
const gltf = JSON.parse(src.toString('utf8', 20, jsonEnd))
const binary = src.subarray(jsonEnd + 8)
const imageViews = gltf.images.map(image => image.bufferView)
assert.equal(imageViews.length, 3)
assert.deepEqual(imageViews, [10, 11, 12])
const align = n => (4 - n % 4) % 4
const work = mkdtempSync(join(tmpdir(), 'andoza-couch-'))
try {
  const chunks = [binary.subarray(0, gltf.bufferViews[imageViews[0]].byteOffset)]
  let cursor = chunks[0].length
  // Fabric colour and roughness, then the much smaller visible wooden feet.
  for (const [i, size] of [1024, 1024, 512].entries()) {
    assert.equal(gltf.images[i].mimeType, 'image/jpeg')
    const view = gltf.bufferViews[imageViews[i]]
    const source = join(work, i + '.jpg')
    const target = join(work, i + '-compact.jpg')
    writeFileSync(source, binary.subarray(view.byteOffset, view.byteOffset + view.byteLength))
    execFileSync('sips', ['-Z', String(size), '-s', 'format', 'jpeg', '-s', 'formatOptions', '90', source, '--out', target])
    const bytes = readFileSync(target)
    const padding = Buffer.alloc(align(bytes.length))
    view.byteOffset = cursor
    view.byteLength = bytes.length
    chunks.push(bytes, padding)
    cursor += bytes.length + padding.length
  }
  gltf.buffers[0].byteLength = cursor
  const json = Buffer.from(JSON.stringify(gltf))
  const header = Buffer.from(src.subarray(0, 20))
  const binHeader = Buffer.from(src.subarray(jsonEnd, jsonEnd + 8))
  header.writeUInt32LE(json.length + align(json.length), 12)
  binHeader.writeUInt32LE(cursor, 0)
  const output = Buffer.concat([header, json, Buffer.alloc(align(json.length), 32), binHeader, ...chunks])
  output.writeUInt32LE(output.length, 8)
  writeFileSync(new URL('couch_84.opt.glb', models), output)
  console.log(src.length, '->', output.length)
} finally {
  rmSync(work, { recursive: true })
}
