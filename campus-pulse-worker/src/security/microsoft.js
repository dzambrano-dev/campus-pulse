const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const scope = "access_as_user";
let cachedKeys;

export function microsoftConfigured(env) {
	return [env.MICROSOFT_TENANT_ID, env.MICROSOFT_API_CLIENT_ID, env.MICROSOFT_SPA_CLIENT_ID]
		.every(value => guid.test(value || "")) &&
		env.MICROSOFT_API_CLIENT_ID !== env.MICROSOFT_SPA_CLIENT_ID;
}

function decode(segment) {
	return Uint8Array.from(atob(segment.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
}

async function getKey(tenant, kid) {
	const now = Date.now();
	if (cachedKeys?.tenant !== tenant || cachedKeys.expires <= now) {
		const response = await fetch(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`);
		if (!response.ok) throw new Error("Microsoft signing keys unavailable");
		const { keys } = await response.json();
		cachedKeys = { tenant, keys, expires: now + 5 * 60_000 };
	}
	return cachedKeys.keys.find(key => key.kid === kid && key.kty === "RSA" && key.use === "sig");
}

export async function verifyMicrosoftToken(token, env) {
	if (!microsoftConfigured(env) || typeof token !== "string" || token.length > 16_384 ||
		!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;

	const [header, payload, signature] = token.split(".");
	const decoder = new TextDecoder();
	const { alg, kid } = JSON.parse(decoder.decode(decode(header)));
	const claims = JSON.parse(decoder.decode(decode(payload)));
	const tenant = env.MICROSOFT_TENANT_ID;
	const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`;
	const now = Math.floor(Date.now() / 1000);
	if (alg !== "RS256" || typeof kid !== "string" || claims.ver !== "2.0" ||
		claims.iss !== issuer || claims.tid !== tenant || claims.aud !== env.MICROSOFT_API_CLIENT_ID ||
		claims.azp !== env.MICROSOFT_SPA_CLIENT_ID || !guid.test(claims.oid || "") ||
		!Number.isSafeInteger(claims.exp) || claims.exp <= now ||
		(claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now)) ||
		typeof claims.scp !== "string" || !claims.scp.split(" ").includes(scope)) return null;

	const jwk = await getKey(tenant, kid);
	if (!jwk || (jwk.issuer && jwk.issuer.replace("{tenantid}", tenant) !== issuer)) return null;
	const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
	const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decode(signature), new TextEncoder().encode(`${header}.${payload}`));
	if (!valid) return null;

	const email = typeof claims.preferred_username === "string" ? claims.preferred_username.trim().toLowerCase() : "";
	return {
		subject: `${tenant}:${claims.oid}`,
		email: /^[^\s@]+@[^\s@]+$/.test(email) ? email : null,
		name: typeof claims.name === "string" ? claims.name : ""
	};
}
