/**
 * Shared button runner for the API gallery pages.
 *
 * Each page lists `[label, action]` entries in `this.entries`; the runner calls
 * the action, follows promises, and appends `label -> ok/fail: value` lines so a
 * device user can see what the host actually returned.
 */

function format(value) {
  if (value === undefined) return ''
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    const text = JSON.stringify(value)
    return text.length > 400 ? text.slice(0, 400) + '…' : text
  } catch (error) {
    return String(value)
  }
}

function errorText(error) {
  if (!error) return 'unknown error'
  return error.errMsg || error.message || String(error)
}

const methods = {
  run(event) {
    const index = Number(event.currentTarget.dataset.index)
    const entry = this.entries && this.entries[index]
    if (!entry) return
    const label = entry[0]
    const action = entry[1]
    try {
      const result = action()
      if (result && typeof result.then === 'function') {
        result.then(
          (value) => {
            // `@tiny-devkit/api` reports platform failures as a resolved
            // `{ errMsg: '<api>:fail ...' }`; surface them as failures.
            const errMsg = value && value.errMsg
            if (typeof errMsg === 'string' && errMsg.indexOf(':fail') >= 0) {
              this.report(label, 'fail', errMsg)
            } else {
              this.report(label, 'ok', value)
            }
          },
          (error) => this.report(label, 'fail', errorText(error)),
        )
      } else {
        const errMsg = result && result.errMsg
        if (typeof errMsg === 'string' && errMsg.indexOf(':fail') >= 0) {
          this.report(label, 'fail', errMsg)
        } else {
          this.report(label, 'ok', result)
        }
      }
    } catch (error) {
      this.report(label, 'fail', errorText(error))
    }
  },

  report(label, status, payload) {
    const detail = status === 'fail' ? ': ' + String(payload) : ': ' + format(payload)
    const line = label + ' -> ' + status + (detail === ': ' ? '' : detail)
    const log = (this.data.log ? this.data.log + '\n' : '') + line
    this.setData({ log })
  },
}

module.exports = { methods, format, errorText }
