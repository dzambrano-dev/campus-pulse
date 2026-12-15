/**
 * demoLogin.js
 * Username-only sign-in for presentations. Off unless DEMO_MODE is "true".
 * Anyone can sign in as any username while it is on, so turn it off after demos.
 */

import { json, jsonError, saveSession, withSessionCookie } from "../utils.js";

export async function demoLogin(request, env) {
	if (env.DEMO_MODE !== "true") return jsonError("Not Found", 404);
	if (request.method === "GET") return json({ enabled: true });
	if (request.method !== "POST") return jsonError("Method not allowed", 405);
	if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
		return jsonError("Send the username as JSON", 415);
	}

	const body = await request.json().catch(() => null);
	const username = typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
	if (!/^[a-z0-9]{5,20}$/.test(username)) {
		return jsonError("Username must be 5-20 characters and contain only letters or numbers");
	}

	const token = crypto.randomUUID();
	const userId = await env.USERNAMES.get(username);
	if (userId && await env.USERS.get(userId)) {
		const maxAge = 7 * 24 * 60 * 60;
		await saveSession(env, token, { userId }, maxAge);
		return withSessionCookie({ status: "complete" }, token, maxAge);
	}

	// New name: the normal signup step picks the avatar and creates the profile.
	await saveSession(env, token, { userId: `demo:${crypto.randomUUID()}`, name: username, onboarding: true }, 600);
	return withSessionCookie({ status: "needs_username", username }, token, 600);
}
