export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

export const fail = (message: string, status = 400) => json({ error: message }, status);
export const forbidden = () => fail("Přihlaste se do editoru.", 401);

export const ID = /^[a-z0-9][a-z0-9-]{2,80}$/;
