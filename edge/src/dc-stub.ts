/** Pengganti node:diagnostics_channel: publish() di lingkup global memicu galat di workerd; tidak ada pelanggan. */
const channel = { hasSubscribers: false, publish() {}, subscribe() {}, unsubscribe() { return false; }, bindStore() {}, unbindStore() { return false; }, runStores<T>(_c: unknown, fn: () => T) { return fn(); } };
const trace = <T>(fn: (...a: unknown[]) => T) => fn();
const tracing = { start: channel, end: channel, asyncStart: channel, asyncEnd: channel, error: channel, hasSubscribers: false, traceSync: trace, tracePromise: trace, traceCallback: trace, subscribe() {}, unsubscribe() {} };
export const hasSubscribers = () => false;
export const subscribe = () => {};
export const unsubscribe = () => false;
export const tracingChannel = () => tracing;
export default { channel: () => channel, hasSubscribers, subscribe, unsubscribe, tracingChannel };
export const channelFactory = () => channel;
export { channelFactory as channel };
