import { json, jsonError, getSessionUser } from "../utils.js";

// Campus events are visible to signed-in users with a profile.
export async function resolveEventAccess(request, env) {
	const userId = await getSessionUser(request, env);
	if (!userId) return { error: jsonError("Invalid session", 401) };
	const user = await env.USERS.get(userId, "json");
	if (!user) return { error: jsonError("Invalid session", 401) };
	const id = new URL(request.url).searchParams.get("id");
	if (!id) return { error: jsonError("Missing event ID", 400) };
	const event = await env.EVENTS.get(id, "json");
	if (!event) return { error: jsonError("Event not found", 404) };
	return { id, event, user, userId };
}

export async function getEvent(request, env) {
	if (request.method !== "GET") return jsonError("Method not allowed", 405);

	try {
		const { id, event, error } = await resolveEventAccess(request, env);
		return error || json({ ...event, id });
	} catch (err) {
		console.error("getEvent error:", err);
		return jsonError("Failed to load event");
	}
}
