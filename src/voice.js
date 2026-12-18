export function attachNativeVoice(host) {
  const plugin = host.Capacitor?.Plugins?.ZhiwoVoice
  if (!plugin || host.ZhiwoNativeVoice) return
  host.ZhiwoNativeVoice = {
    start(options) {
      plugin.start({}, (event, error) => {
        if (error || event?.reason || !event) return options.onError(event?.reason)
        if (event.text) options.onResult(event.text)
        if (!event.partial) options.onEnd()
      })
    },
    stop: () => plugin.stop(),
    cancel: () => plugin.cancel()
  }
}

export function startVoice(onText, onEnd, host = window) {
  attachNativeVoice(host)
  const native = host.ZhiwoNativeVoice
  const Recognition = host.SpeechRecognition || host.webkitSpeechRecognition
  const options = { lang: 'zh-CN', interimResults: true }
  let engine
  let closed = false
  function finish(failed = false, reason) {
    if (closed) return
    closed = true
    onEnd(failed, reason)
  }
  function result(text) {
    if (!closed) onText(text)
  }
  try {
    if (native?.start) {
      engine = native
      native.start({ ...options, onResult: result, onEnd: () => finish(), onError: reason => finish(true, reason) })?.catch?.(() => finish(true))
    } else {
      if (!host.navigator.onLine || !Recognition) return finish(true)
      engine = new Recognition()
      if (!('processLocally' in engine)) return finish(true)
      Object.assign(engine, options, { processLocally: true })
      if (engine.processLocally !== true) return finish(true)
      engine.onresult = event => result(Array.from(event.results, entry => entry[0].transcript).join(''))
      engine.onend = () => finish()
      engine.onerror = () => finish(true)
      engine.start()?.catch?.(() => finish(true))
    }
  } catch {
    finish(true)
  }
  if (closed) return
  return {
    stop() {
      if (closed) return
      try {
        engine.stop()?.catch?.(() => finish(true))
      } catch {
        finish(true)
      }
    },
    cancel() {
      if (closed) return
      closed = true
      const cancel = engine.abort ?? engine.cancel ?? engine.stop
      try {
        cancel.call(engine)?.catch?.(() => {})
      } catch {}
    }
  }
}

export function bindHold(button, start, release, cancel) {
  let press
  let held = false
  let suppressClick = false
  document.addEventListener('pointerdown', () => { suppressClick = false }, true)
  button.oncontextmenu = event => event.preventDefault()
  button.onpointerdown = event => {
    held = false
    if (!event.isPrimary || event.button !== 0 || !button.hasAttribute('data-voice')) return
    button.setPointerCapture(event.pointerId)
    press = { id: event.pointerId, top: event.clientY, timer: setTimeout(() => {
      held = true
      start()
    }, 350) }
  }
  document.addEventListener('pointermove', event => {
    if (press?.id !== event.pointerId || press.top - event.clientY < 60) return
    clearTimeout(press.timer)
    press = null
    if (held) cancel()
    held = true
    suppressClick = true
  })
  function end(event) {
    if (press?.id !== event.pointerId) return
    clearTimeout(press.timer)
    press = null
    suppressClick = held
    if (held) event.type === 'pointerup' ? release() : cancel()
  }
  document.addEventListener('pointerup', end)
  document.addEventListener('pointercancel', end)
  document.addEventListener('click', event => {
    if (suppressClick && event.detail) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    suppressClick = false
  }, true)
}
