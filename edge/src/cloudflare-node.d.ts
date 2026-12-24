/** Belum ada di @cloudflare/workers-types versi terpasang. */
declare module "cloudflare:node" {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}
