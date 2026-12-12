worker.onMessage(function (message) {
  worker.postMessage({ echo: message && message.value })
})
