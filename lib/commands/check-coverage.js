const { relative, resolve } = require('path')
const { readFile } = require('fs/promises')
const Report = require('../report')

exports.command = 'check-coverage'

exports.describe = 'check whether coverage is within thresholds provided'

exports.builder = function (yargs) {
  yargs
    .example('$0 check-coverage --lines 95', "check whether the JSON in c8's output folder meets the thresholds provided")
}

exports.handler = function (argv) {
  // TODO: this is a workaround until yargs gets upgraded to v17, see https://github.com/bcoe/c8/pull/332#discussion_r721636191
  if (argv['100']) {
    argv.lines = 100
    argv.functions = 100
    argv.branches = 100
    argv.statements = 100
  }

  const report = Report({
    include: argv.include,
    exclude: argv.exclude,
    extension: argv.extension,
    reporter: Array.isArray(argv.reporter) ? argv.reporter : [argv.reporter],
    reportsDirectory: argv['reports-dir'],
    tempDirectory: argv.tempDirectory,
    watermarks: argv.watermarks,
    resolve: argv.resolve,
    omitRelative: argv.omitRelative,
    wrapperLength: argv.wrapperLength,
    all: argv.all
  })
  return exports.checkCoverages(argv, report)
}

exports.checkCoverages = async function (argv, report) {
  const thresholds = {
    lines: argv.lines,
    functions: argv.functions,
    branches: argv.branches,
    statements: argv.statements
  }
  const map = await report.getCoverageMapFromAllCoverageFiles()
  const additions = argv.linesFromDiff && await addedLineCoverage(map, argv.linesFromDiff)
  if (argv.perFile) {
    map.files().forEach(file => {
      checkCoverage(map.fileCoverageFor(file).toSummary(), thresholds, file, additions?.get(file))
    })
  } else {
    checkCoverage(map.getCoverageSummary(), thresholds, undefined, additions?.getTotal())
  }
}

async function addedLineCoverage (map, patchFile) {
  const { patchCoordinates } = await import('@mattbusel/throng-review/coordinates')
  const diff = await readFile(patchFile, 'utf8')
  if (diff.trim() && !diff.startsWith('diff --git ')) {
    throw new Error('Expected a Git patch for --lines-from-diff')
  }

  // Match paths against the remapped coverage map. Never read a file named in a patch.
  const files = new Map(map.files().map(file => [resolve(file), file]))
  const counts = new Map()
  let covered = 0
  let total = 0
  for (const patch of diff.split(/\n(?=diff --git )/)) {
    const hunk = patch.indexOf('\n@@ ')
    if (hunk < 0) continue
    const name = /^\+\+\+ (.+)$/m.exec(patch.slice(0, hunk))?.[1].replace(/\t$/, '')
    if (name === '/dev/null') continue
    if (!name?.startsWith('b/')) {
      throw new Error('Expected a b/ path. Use git -c core.quotePath=false diff --default-prefix')
    }
    const file = files.get(resolve(name.slice(2)))
    if (!file) continue
    const lines = map.fileCoverageFor(file).getLineCoverage()
    const added = counts.get(file) || { covered: 0, total: 0 }
    for (const row of patchCoordinates(patch)) {
      if (row.type !== 'added' || lines[row.newLine] === undefined) continue
      added.total++
      total++
      if (lines[row.newLine] > 0) {
        added.covered++
        covered++
      }
    }
    counts.set(file, added)
  }

  if (!total) console.warn('No added lines matched the coverage map')
  return {
    get: file => counts.get(file) || { covered: 0, total: 0 },
    getTotal: () => ({ covered, total })
  }
}

function checkCoverage (summary, thresholds, file, additions) {
  Object.keys(thresholds).forEach(key => {
    const added = key === 'lines' && additions
    if (added && !added.total) return
    const coverage = added ? Math.floor(10000 * added.covered / added.total) / 100 : summary[key].pct
    const metric = added ? 'added lines' : key
    if (coverage < thresholds[key]) {
      process.exitCode = 1
      if (file) {
        console.error(
          'ERROR: Coverage for ' + metric + ' (' + coverage + '%) does not meet threshold (' + thresholds[key] + '%) for ' +
            relative('./', file).replace(/\\/g, '/') // standardize path for Windows.
        )
      } else {
        console.error('ERROR: Coverage for ' + metric + ' (' + coverage + '%) does not meet global threshold (' + thresholds[key] + '%)')
      }
    }
  })
}
