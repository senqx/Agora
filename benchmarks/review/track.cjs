async function track(file, details, work) {
  const fs = require('node:fs')
  function write(active) {
    const temp = file + '.tmp'
    try {
      fs.writeFileSync(temp, JSON.stringify({ ...details, active, at: Date.now() }))
      fs.renameSync(temp, file)
    } catch {
      // The optional live indicator must never cancel an inference or lose its answer.
      clearInterval(timer)
    }
  }
  const timer = setInterval(() => write(true), 3000)
  timer.unref()
  write(true)
  try {
    return await work()
  } finally {
    clearInterval(timer)
    write(false)
  }
}
module.exports = track
