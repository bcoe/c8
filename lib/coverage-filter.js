'use strict'

/* Adapted from test-exclude 8.0.0 (istanbuljs/test-exclude).
 * Copyright (c) 2016, Contributors
 *
 * Permission to use, copy, modify, and/or distribute this software
 * for any purpose with or without fee is hereby granted, provided
 * that the above copyright notice and this permission notice
 * appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES
 * OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE
 * LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES
 * OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
 * WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
 * ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */

const path = require('path')
const { glob, globSync } = require('glob')
const { minimatch } = require('minimatch')
const { defaults } = require('@istanbuljs/schema')

class CoverageFilter {
  constructor (opts = {}) {
    Object.assign(this, { relativePath: true }, defaults.testExclude)

    for (const [name, value] of Object.entries(opts)) {
      if (value !== undefined) this[name] = value
    }

    if (typeof this.include === 'string') this.include = [this.include]
    if (typeof this.exclude === 'string') this.exclude = [this.exclude]
    if (typeof this.extension === 'string') this.extension = [this.extension]
    else if (this.extension.length === 0) this.extension = false

    this.include = this.include && this.include.length > 0
      ? prepGlobPatterns(this.include)
      : false

    if (this.excludeNodeModules && !this.exclude.includes('**/node_modules/**')) {
      this.exclude = this.exclude.concat('**/node_modules/**')
    }

    this.exclude = prepGlobPatterns(this.exclude)
    this.handleNegation()
  }

  handleNegation () {
    const isNegated = pattern => pattern.startsWith('!')
    const isPositive = pattern => !isNegated(pattern)
    const stripNegation = pattern => pattern.slice(1)

    if (Array.isArray(this.include)) {
      const includeNegated = this.include.filter(isNegated).map(stripNegation)
      this.exclude.push(...prepGlobPatterns(includeNegated))
      this.include = this.include.filter(isPositive)
    }

    this.excludeNegated = prepGlobPatterns(this.exclude.filter(isNegated).map(stripNegation))
    this.exclude = this.exclude.filter(isPositive)
  }

  shouldInstrument (filename, relFile) {
    if (this.extension && !this.extension.some(ext => filename.endsWith(ext))) return false

    let pathToCheck = filename
    if (this.relativePath) {
      relFile = relFile || path.relative(this.cwd, filename)
      if (isOutsideDir(this.cwd, filename)) return false
      pathToCheck = relFile.replace(/^\.[\\/]/, '')
    }

    const matches = pattern => minimatch(pathToCheck, pattern, { dot: true })
    return (!this.include || this.include.some(matches)) &&
      (!this.exclude.some(matches) || this.excludeNegated.some(matches))
  }

  globSync (cwd = this.cwd) {
    return globSync(getExtensionPattern(this.extension), this.globOptions(cwd))
      .filter(file => this.shouldInstrument(path.resolve(cwd, file)))
  }

  async glob (cwd = this.cwd) {
    const files = await glob(getExtensionPattern(this.extension), this.globOptions(cwd))
    return files.filter(file => this.shouldInstrument(path.resolve(cwd, file)))
  }

  globOptions (cwd) {
    const options = { cwd, nodir: true, dot: true, posix: true }
    // Negated excludes can re-include files under an ignored directory.
    if (this.excludeNegated.length === 0) options.ignore = this.exclude
    return options
  }
}

function isOutsideDir (dir, filename) {
  if (process.platform === 'win32') {
    return !minimatch(path.resolve(dir, filename), path.join(dir, '**'), {
      dot: true,
      windowsPathsNoEscape: true
    })
  }
  return /^\.\./.test(path.relative(dir, filename))
}

function prepGlobPatterns (patterns) {
  return patterns.reduce((result, pattern) => {
    // Allow gitignore-style directory exclusion.
    if (!/\/\*\*$/.test(pattern)) result.push(pattern.replace(/\/$/, '') + '/**')
    // **/foo.js should also match foo.js in the root.
    if (/^\*\*\//.test(pattern)) result.push(pattern.replace(/^\*\*\//, ''))
    result.push(pattern)
    return result
  }, [])
}

function getExtensionPattern (extensions) {
  if (!extensions) return '**'
  if (extensions.length === 1) return `**/*${extensions[0]}`
  return `**/*{${extensions.join(',')}}`
}

module.exports = CoverageFilter
