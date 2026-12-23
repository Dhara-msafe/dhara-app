/**
 * Android: let DHARA's network client notice a dead connection (23 Dec 2026).
 *
 * React Native creates OkHttp with every timeout off. When the phone lost
 * signal, the open connection died silently and every later request kept
 * waiting on it, so live location stayed frozen after the signal was back
 * until the app was reopened.
 *
 *  - pingInterval: an open HTTP/2 connection is checked every 10 s; no answer
 *    = it is dropped and the next request opens a fresh one.
 *  - connectTimeout / writeTimeout: a connection that cannot be opened, or an
 *    upload that has stopped moving, gives up instead of hanging.
 *  - readTimeout stays off on purpose: chat answers and the live page's
 *    20-second wait are slow but alive, and the ping covers a dead line.
 *
 * Covers fetch (expo/fetch), React Native networking and images alike: they
 * all take their client from OkHttpClientProvider.
 */
const { withMainApplication } = require('expo/config-plugins');

const MARK = 'DHARA reconnecting http';
const SUPER_ON_CREATE = 'super.onCreate()';

const CODE = `
    // ${MARK}: see plugins/withReconnectingHttp.js
    com.facebook.react.modules.network.OkHttpClientProvider.setOkHttpClientFactory {
      com.facebook.react.modules.network.OkHttpClientProvider.createClientBuilder(applicationContext)
        .connectTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
        .writeTimeout(30, java.util.concurrent.TimeUnit.SECONDS)
        .pingInterval(10, java.util.concurrent.TimeUnit.SECONDS)
        .build()
    }`;

function addReconnectingHttp(source) {
  if (source.includes(MARK)) return source;
  const at = source.indexOf(SUPER_ON_CREATE);
  // Fail the build rather than ship an APK that quietly lacks this.
  if (at < 0) throw new Error('[withReconnectingHttp] MainApplication.kt has no "super.onCreate()"');
  const end = at + SUPER_ON_CREATE.length;
  return source.slice(0, end) + CODE + source.slice(end);
}

module.exports = function withReconnectingHttp(config) {
  return withMainApplication(config, (cfg) => {
    cfg.modResults.contents = addReconnectingHttp(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.addReconnectingHttp = addReconnectingHttp;
