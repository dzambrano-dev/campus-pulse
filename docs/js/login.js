/**
 * login.js
 * Handles:
 * - Session validation
 * - Login flow
 * - Signup flow
 * - UI transitions
 */


import { API, checkSession, clearErrors, showError, redirect, safeJson, setLoading, convertToWebP } from "./utils.js";
import { openPolicies } from "./policies.js";


// Cards
const loginCard = document.getElementById("login-card");
const signupCard = document.getElementById("signup-card");

// Buttons
const outlookButton = document.getElementById("outlook-button");
const demoLoginForm = document.getElementById("demo-login");
const demoLoginButton = document.getElementById("demo-login-button");
const demoUsernameInput = document.getElementById("demo-username-input");
const signupSubmitButton = document.getElementById("signup-submit-button");

// Errors
const authError = document.getElementById("auth-error");
const signupError = document.getElementById("signup-error");

// Inputs
const avatarPreview = document.getElementById("avatar-preview");
const usernameInput = document.getElementById("username-input");
const policyCheckbox = document.getElementById("policy-checkbox");

// Outlook
const microsoftApiClientId = "52e3a1fb-072c-4588-b2c7-f384a640cb89"; // Set to the Campus Pulse API registration's application ID.
const apiScope = `api://${microsoftApiClientId}/access_as_user`;
const msalConfig = {
    auth: {
        clientId: "7f6e2f9e-9c4a-4aab-88d0-e95ce724e9dc",
        authority: "https://login.microsoftonline.com/d175679b-acd3-4644-be82-af041982977a",
        redirectUri: new URL("./", window.location.href).href
    }
};

const msalInstance = new msal.PublicClientApplication(msalConfig);


// DOM ready
document.addEventListener("DOMContentLoaded", async () => {
    // Attach listeners
    init();

    // Handle Microsoft Redirect
    try {
        const response = await msalInstance.handleRedirectPromise();

        if (response) {
            await handleMicrosoftUser(response);
            return;
        }
    } catch (error) {
        console.error("Redirect error:", error);
        displayLoginError("Microsoft sign-in failed. Please try again.");
        return;
    }

    // Normal session check
    const isLoggedIn = await checkSession();

    // Smooth exit
    if (isLoggedIn) {
        document.body.classList.add("fade-out");
        setTimeout(() => redirect("app.html"), 300);
        return;
    }

    // Show login page
    showLogin();
    showDemoLoginIfEnabled();
});

// Initialize UI
function init() {
    // Clear errors on input
    document.querySelectorAll("input").forEach(input => {
        input.addEventListener("input", () => { clearErrors(authError, signupError) });
    });

    // UI navigation
    signupSubmitButton.addEventListener("click", handleSignupSubmit);
    outlookButton.addEventListener("click", handleOutlookAuth);
    demoLoginForm.addEventListener("submit", handleDemoLogin);
    usernameInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            handleSignupSubmit();
        }
    })

    // Add avatar interaction
    const avatarInput = document.getElementById("avatar-input");

    // Policy links open the viewer without toggling the checkbox
    document.querySelectorAll(".policy-link").forEach(link => {
        link.addEventListener("click", (event) => {
            event.preventDefault();
            openPolicies(link.dataset.policy);
        });
    });
    policyCheckbox.addEventListener("change", () => clearErrors(signupError));

    const avatarPicker = document.querySelector(".avatar-picker");
    avatarPicker.addEventListener("click", () => {
        avatarInput.click();
    });
    avatarPicker.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            avatarInput.click();
        }
    });

    avatarInput.addEventListener("change", async () => {
        const file = avatarInput.files[0];
        if (!file) return;

        const webp = await convertToWebP(file);
        avatarPreview.src = webp;
        window.selectedAvatar = webp;
    });
}

// The Worker answers only while DEMO_MODE is on.
async function showDemoLoginIfEnabled() {
    try {
        const res = await fetch(`${API}/demo-login`, { credentials: "include" });
        demoLoginForm.hidden = !res.ok;
    } catch {}
}

async function handleDemoLogin(event) {
    event.preventDefault();
    clearErrors(authError);
    setLoading(demoLoginButton, true);
    try {
        const res = await fetch(`${API}/demo-login`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username: demoUsernameInput.value })
        });
        const data = await safeJson(res);
        setLoading(demoLoginButton, false);

        if (!res.ok) {
            showError(authError, data?.error || "Login failed");
        } else if (data.status === "complete") {
            document.body.classList.add("fade-out");
            setTimeout(() => redirect("app.html"), 300);
        } else if (data.status === "needs_username") {
            usernameInput.value = data.username;
            showSignup();
        }
    } catch {
        setLoading(demoLoginButton, false);
        showError(authError, "Network error");
    }
}

function displayLoginError(message) {
    showLogin();
    document.body.classList.remove("fade-out");
    setLoading(outlookButton, false);
    showError(authError, message);
}

async function handleOutlookAuth() {
    if (!microsoftApiClientId) {
        displayLoginError("Microsoft sign-in is not configured.");
        return;
    }
    setLoading(outlookButton, true);
    document.body.classList.add("fade-out");
    try {
        await msalInstance.loginRedirect({ scopes: ["User.Read"] });
    } catch {
        displayLoginError("Microsoft sign-in failed. Please try again.");
    }
}

async function handleMicrosoftUser(response) {
    const account = response?.account;

    if (!account || !microsoftApiClientId) {
        displayLoginError("Microsoft sign-in could not be completed.");
        return;
    }

    const name = account.name;

    if (name && !usernameInput.value) {
        usernameInput.value = name.toLowerCase().replace(/\s+/g, "").slice(0, 20);
    }
    try {
        let apiToken = response;
        if (!response.scopes?.some(scope => scope === apiScope || scope === "access_as_user")) {
            try {
                apiToken = await msalInstance.acquireTokenSilent({ account, scopes: [apiScope] });
            } catch (error) {
                if (!(error instanceof msal.InteractionRequiredAuthError)) throw error;
                await msalInstance.acquireTokenRedirect({ account, scopes: [apiScope] });
                return;
            }
        }

        const endpoint = `${API}/login`;
        const res = await fetch(endpoint, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accessToken: apiToken.accessToken })
        });

        const data = await safeJson(res);

        if (!res.ok) {
            displayLoginError(data?.error || "Login failed");
            return;
        }

        if (data.status === "complete") {
            document.body.classList.add("fade-out");
            setTimeout(() => redirect("app.html"), 300);
        } else if (data.status === "needs_username") {
            showSignup();
            try {
                const graphToken = await msalInstance.acquireTokenSilent({ account, scopes: ["User.Read"] });
                await set_outlook_avatar(graphToken);
            } catch {
                // The existing avatar picker is available when Graph has no photo.
            }
        }
    } catch (error) {
        console.error(error);
        displayLoginError("Authentication failed");
    }
}

async function set_outlook_avatar(response) {
    if (!response?.accessToken) return;

    try {
        const photoRes = await fetch(
            "https://graph.microsoft.com/v1.0/me/photo/$value",
            {
                headers: {
                    Authorization: `Bearer ${response.accessToken}`
                }
            }
        );

        if (!photoRes.ok || window.selectedAvatar) return;
        const blob = await photoRes.blob();
        const file = new File([blob], "avatar", { type: blob.type });
        const webp = await convertToWebP(file);
        if (window.selectedAvatar) return;
        avatarPreview.src = webp;
        window.selectedAvatar = webp;
    } catch (err) {
        console.warn("No profile photo found");
    }
}

async function handleSignupSubmit() {
    const username = usernameInput.value.trim();
    const avatar = window.selectedAvatar;

    clearErrors(signupError);
    setLoading(signupSubmitButton, true);

    // Validation
    if (!username) {
        setLoading(signupSubmitButton, false);
        showError(signupError, "Enter a username");
        return;
    }

    if (!avatar) {
        setLoading(signupSubmitButton, false);
        showError(signupError, "Choose a profile picture");
        return;
    }

    if (!policyCheckbox.checked) {
        setLoading(signupSubmitButton, false);
        showError(signupError, "Please agree to the terms and policies to continue");
        return;
    }

    try {
        const endpoint = `${API}/signup`;
        const res = await fetch(endpoint, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ avatar, username })
        });

        const data = await safeJson(res);

        if (!res.ok) {
            setLoading(signupSubmitButton, false);
            showError(signupError, data.error || "Signup failed");
            return;
        }

        // Success
        document.body.classList.add("fade-out");
        setTimeout(() => redirect("interests.html"), 300);
    } catch (error) {
        console.error(error);
        setLoading(signupSubmitButton, false);
        showError(signupError, "Network error");
    }
}

function showLogin() {
    signupCard.classList.remove("active");
    loginCard.classList.add("active");
}

function showSignup() {
    loginCard.classList.remove("active");
    signupCard.classList.add("active");
}
