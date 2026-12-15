/**
 * signup.js
 * API call for creating accounts
 */

import { jsonError, withSessionCookie, base64ToArrayBuffer, parseCookies, readSession, saveSession } from "../utils.js"

export async function signup(request, env) {
	// Only allow POST requests
	if (request.method !== "POST") return jsonError("Method not allowed", 405);
	if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
		return jsonError("Send signup details as JSON", 415);
	}

	try {
		const { avatar, username } = await request.json();

		const normalizedUsername = username?.trim().toLowerCase();
		const validationError = validateSignup(avatar, normalizedUsername);
		if (validationError) return jsonError(validationError);

		// Check username availability
		const existingUsername = await env.USERNAMES.get(normalizedUsername);
		if (existingUsername) return jsonError("This username already exists");

		const { sessionToken } = parseCookies(request.headers.get("Cookie"));
		const session = await readSession(request, env);
		if (!session?.onboarding) return jsonError("Invalid onboarding session", 401);
		const { email, name, userId } = session;
		if (await env.USERS.get(userId) || (email && await env.EMAILS.get(email))) {
			return jsonError("Sign in again to continue with your existing profile", 409);
		}

		// Upload avatar to R2
		const avatarBuffer = base64ToArrayBuffer(avatar);
		const avatarKey = `avatars/${userId}.webp`;
		await env.ASSETS.put(avatarKey, avatarBuffer, {
			httpMetadata: { contentType: "image/webp" }
		});

		// Create user record
		const user = {
			id: userId,
			email,
			name: name,
			username: normalizedUsername,
			previousUsernames: [],
			avatar: avatarKey,
			role: "user",
			interests: [],
			createdEvents: [],
			oauth: Boolean(email)
		};

		// Store data
		await env.USERS.put(userId, JSON.stringify(user));
		if (email) await env.EMAILS.put(email, userId);
		await env.USERNAMES.put(normalizedUsername, userId);

		// Upgrade session to permanent
		await env.SESSIONS.delete(`verified:${sessionToken}`);
		const newToken = crypto.randomUUID();
		const maxAge = 60 * 60 * 24 * 7;
		await saveSession(env, newToken, { userId }, maxAge);
		return withSessionCookie({ success: true }, newToken, maxAge);
	} catch (error) {
		// Handle unexpected errors
		return jsonError("Invalid request");
	}
}

// Validate signup and return an error if invalid
function validateSignup(avatar, username) {
    if (!avatar || !username) return "Missing a required field";
    if (!validateUsername(username)) return "Username must be 5-20 characters and contain only letters or numbers";
    return null;
}

// Username must be alphanumeric and between 5 and 20 characters
function validateUsername(username) {
    return /^[a-zA-Z0-9]{5,20}$/.test(username);
}
