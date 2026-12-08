import { jsonError, saveSession, withSessionCookie } from "../utils.js";
import { microsoftConfigured, verifyMicrosoftToken } from "../security/microsoft.js";

export async function login(request, env) {
	if (request.method !== "POST") return jsonError("Method not allowed", 405);
	if (!microsoftConfigured(env) || !env.DISCUSSIONS || !env.SESSIONS) {
		return jsonError("Microsoft sign-in is not configured", 503);
	}
	if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
		return jsonError("Send the sign-in proof as JSON", 415);
	}

	let identity;
	try {
		const { accessToken } = await request.json();
		identity = await verifyMicrosoftToken(accessToken, env);
	} catch {
		return jsonError("Microsoft sign-in could not be verified", 401);
	}
	if (!identity) return jsonError("Microsoft sign-in could not be verified", 401);

	try {
		const { subject, email, name } = identity;
		const linked = await env.DISCUSSIONS.prepare(
			"SELECT user_id FROM legacy_microsoft_profiles WHERE subject = ?"
		).bind(subject).first();
		const userId = linked?.user_id || `entra:${subject}`;
		const token = crypto.randomUUID();

		if (await env.USERS.get(userId)) {
			const maxAge = 7 * 24 * 60 * 60;
			await saveSession(env, token, { userId }, maxAge);
			return withSessionCookie({ status: "complete" }, token, maxAge);
		}
		if (linked || (email && await env.EMAILS.get(email))) {
			return jsonError("Ask the Campus Pulse administrator to link your existing profile", 409);
		}
		if (!email) return jsonError("Microsoft did not provide a campus sign-in address", 403);

		await saveSession(env, token, { email, name, userId, onboarding: true }, 600);
		return withSessionCookie({ status: "needs_username" }, token, 600);
	} catch (error) {
		console.error("Microsoft session creation failed", error);
		return jsonError("Sign-in is temporarily unavailable", 503);
	}
}
