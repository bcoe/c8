/* global describe, it */

const assert = require('assert').strict
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('fs')
const { tmpdir } = require('os')
const path = require('path')
const CoverageFilter = require('../lib/coverage-filter')

const files = [
  'src/.hidden.js',
  'src/generated/keep.ts',
  'src/generated/skip.ts',
  'src/index.js',
  'src/node_modules/dependency/index.js',
  'src/skip.js',
  'src/types.ts',
  'src/notes.md',
  'outside.js'
]

describe('coverage filter', () => {
  it('applies brace patterns, negation, extensions and node_modules exclusions to both traversal and direct matching', async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'c8-filter-'))
    try {
      for (const file of files) {
        const filename = path.join(cwd, file)
        mkdirSync(path.dirname(filename), { recursive: true })
        writeFileSync(filename, '')
      }

      const filter = new CoverageFilter({
        cwd,
        include: ['src/**/*.{js,ts,md}', '!src/skip.js'],
        exclude: ['src/generated', '!src/generated/keep.ts'],
        extension: ['.js', '.ts']
      })
      const expected = ['src/.hidden.js', 'src/generated/keep.ts', 'src/index.js', 'src/types.ts']
      assert.deepEqual(filter.globSync().sort(), expected)
      assert.deepEqual((await filter.glob()).sort(), expected)
      assert.deepEqual(files.filter(file => filter.shouldInstrument(path.join(cwd, file))).sort(), expected)
      assert.equal(filter.shouldInstrument(path.resolve(cwd, '../src/index.js')), false)
    } finally {
      rmSync(cwd, { force: true, recursive: true })
    }
  })

  it('only traverses ignored directories when re-inclusion is possible', () => {
    const filter = new CoverageFilter({ exclude: 'src/generated', extension: '.ts' })
    assert.ok(filter.globOptions(process.cwd()).ignore.includes('src/generated/**'))
    assert.equal(filter.shouldInstrument(path.resolve('src/index.ts')), true)
    assert.equal(filter.shouldInstrument(path.resolve('src/generated/index.ts')), false)
  })
})
