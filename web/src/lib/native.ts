/** Bridge to the iPad app's native code. Undefined when running in a normal browser. */
interface NativeHandler {
  postMessage(message: Record<string, unknown>): Promise<unknown>;
}

declare global {
  interface Window {
    webkit?: { messageHandlers?: { native?: NativeHandler } };
  }
}

export const native: NativeHandler | undefined = window.webkit?.messageHandlers?.native;

export const isNativeApp = native !== undefined;
