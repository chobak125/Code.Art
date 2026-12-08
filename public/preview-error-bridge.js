(function () {
  if (window.__CODEART_ERROR_BRIDGE_INSTALLED__) {
    return;
  }

  window.__CODEART_ERROR_BRIDGE_INSTALLED__ = true;

  var lastSent = '';
  var lastSentAt = 0;

  function reportError(title, message, stack) {
    try {
      var cleanMsg = String(message || 'Unknown preview runtime error').slice(0, 800);
      var key = title + ':' + cleanMsg;
      var now = Date.now();

      if (key === lastSent && now - lastSentAt < 2500) {
        return;
      }

      lastSent = key;
      lastSentAt = now;

      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          {
            type: 'CODEART_PREVIEW_ERROR',
            title: String(title || 'خطای اجرای پیش‌نمایش'),
            message: cleanMsg,
            stack: stack ? String(stack).slice(0, 2000) : '',
          },
          '*',
        );
      }
    } catch (_) {
      /* ignore bridge errors */
    }
  }

  window.addEventListener('error', function (event) {
    var msg = (event && event.message) || 'Uncaught exception';
    var stack = (event && event.error && event.error.stack) || (event && event.filename ? event.filename + ':' + event.lineno : '');
    reportError('Uncaught Exception', msg, stack);
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event ? event.reason : null;
    var msg = reason && reason.message ? reason.message : String(reason || 'Unhandled Promise Rejection');
    var stack = reason && reason.stack ? reason.stack : '';
    reportError('Unhandled Promise Rejection', msg, stack);
  });

  var origConsoleError = console.error;
  console.error = function () {
    try {
      var parts = [];
      for (var i = 0; i < arguments.length; i++) {
        var arg = arguments[i];
        if (arg instanceof Error) {
          parts.push(arg.message || String(arg));
        } else if (typeof arg === 'string') {
          parts.push(arg);
        } else {
          try {
            parts.push(JSON.stringify(arg));
          } catch (_) {
            parts.push(String(arg));
          }
        }
      }
      var joined = parts.join(' ').trim();
      if (joined && !/ResizeObserver loop/i.test(joined)) {
        reportError('Console Error', joined, '');
      }
    } catch (_) {
      /* ignore */
    }
    if (typeof origConsoleError === 'function') {
      return origConsoleError.apply(console, arguments);
    }
  };
})();
