/**
 * `fetch` yang aman disimpan sebagai properti. Workers menolak `this.fetchFn(...)` bila isinya `fetch`
 * global ("Illegal invocation"); Node tidak, jadi kesalahan ini hanya muncul di server online.
 */
export const httpFetch: typeof fetch = (input, init) => fetch(input, init);
