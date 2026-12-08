/**
 * utils.js
 * Shared API helpers
 */


import { microsoftConfigured } from "./security/microsoft.js";

// Create a JSON response with content-type header
export function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json" }
    });
}

// Create an error response
export function jsonError(message, status = 400) {
    return json({ error: message }, status);
}

// Retrieve cookies
export function parseCookies(cookieHeader) {
	if (!cookieHeader) return {};
	return Object.fromEntries(cookieHeader.split("; ").map(c => c.split("=")));
}

// The key prefix excludes sessions minted by the old email-only login.
export async function readSession(request, env) {
	const { sessionToken } = parseCookies(request.headers.get("Cookie"));
	if (!sessionToken || !env.SESSIONS || !env.DISCUSSIONS || !microsoftConfigured(env)) return null;
	return env.SESSIONS.get(`verified:${sessionToken}`, "json");
}

export async function saveSession(env, token, session, expirationTtl) {
	await env.SESSIONS.put(`verified:${token}`, JSON.stringify(session), { expirationTtl });
}

export async function getSessionUser(request, env) {
	const session = await readSession(request, env);
	return session && !session.onboarding ? session.userId : null;
}

// Resolve session cookie
export function withSessionCookie(responseBody, token, maxAge) {
	return new Response(JSON.stringify(responseBody), {
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": "no-store",
			"Set-Cookie": [
				`sessionToken=${token}`,
				"HttpOnly",
				"Secure",
				"SameSite=None",
				"Path=/",
				`Max-Age=${maxAge}`
			].join("; ")
		}
	});
}

// Validate user role
export async function requireRole(request, env, allowedRoles) {
	const userId = await getSessionUser(request, env);
	if (!userId) return { error: "Unauthorized", status: 401 };

	const storedUser = await env.USERS.get(userId);
	if (!storedUser) return { error: "User not found", status: 404 };

	const user = JSON.parse(storedUser);

	if (!allowedRoles.includes(user.role)) {
		return { error: "Forbidden", status: 403 };
	}

	return user;
}

// Convert base64 to buffer
export function base64ToArrayBuffer(base64) {
	const binary = atob(base64.split(",")[1]);
	const bytes = new Uint8Array(binary.length);

	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}

	return bytes;
}
