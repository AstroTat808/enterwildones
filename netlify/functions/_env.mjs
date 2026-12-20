export function rawEnv(name, fallback = '') {
  const netlifyValue = globalThis.Netlify?.env?.get?.(name);
  const processValue = typeof process !== 'undefined' ? process.env?.[name] : undefined;
  const value = netlifyValue ?? processValue;
  return value === undefined || value === null || value === '' ? fallback : String(value);
}

import { AsyncLocalStorage } from 'node:async_hooks';
const scope = new AsyncLocalStorage();
export const withOverrides = (values, callback) => scope.run(values, callback);
export function env(name, fallback = '') {
  return scope.getStore()?.[name] ?? rawEnv(name, fallback);
}
