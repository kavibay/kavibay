//! Static catalog of credential types — one entry per integration.
//!
//! Adding an integration means adding a `CredentialTypeDef` here plus the API
//! module that uses it. No new database, no new commands, no new settings UI.

use super::types::{
    AuthCodeDef, AuthCodeExtras, AuthKind, ClientSource, CredentialTypeDef, DeviceCodeDef,
    FieldDef, FieldKind, IdentityProbe, Injection, TestRequest,
};

/// Type id constants — used by API modules and (later) extension manifests.
pub const GITHUB_PAT: &str = "githubPat";
pub const LINEAR_API: &str = "linearApi";
pub const NOTION_API: &str = "notionApi";
pub const TMDB_API: &str = "tmdbApi";
pub const N8N_API: &str = "n8nApi";
pub const SPOTIFY_OAUTH2: &str = "spotifyOAuth2";
pub const FITBIT_OAUTH2: &str = "fitbitOAuth2";
pub const CLOUDFLARE_WORKERS_AI: &str = "cloudflareWorkersAi";
pub const ANTHROPIC_API: &str = "anthropicApi";
pub const OPENAI_API: &str = "openaiApi";
pub const OPENAI_CHATGPT: &str = "openaiChatgpt";
pub const DEEPSEEK_API: &str = "deepseekApi";
pub const OPENROUTER_API: &str = "openrouterApi";
pub const GOOGLE_CALENDAR_OAUTH2: &str = "googleCalendarOAuth2";
pub const TADO_OAUTH2: &str = "tadoOAuth2";
pub const HOME_ASSISTANT_API: &str = "homeAssistantApi";
pub const WEB_SOURCE: &str = "webSource";
pub const GMAIL_OAUTH2: &str = "gmailOAuth2";
pub const TODOIST_API: &str = "todoistApi";
pub const JIRA_API: &str = "jiraApi";
/// GitHub personal access token (single secret field).
const GITHUB: CredentialTypeDef = CredentialTypeDef {
    id: GITHUB_PAT,
    display_name: "GitHub Personal Access Token",
    description: "Fine-grained or classic PAT with read access to Actions of the repositories you want to watch.",
    docs_url: Some("https://github.com/settings/tokens"),
    fields: &[FieldDef {
        key: "token",
        label: "Personal Access Token",
        kind: FieldKind::Password,
        required: true,
        placeholder: Some("ghp_… / github_pat_…"),
        help: Some("Needs `repo` (classic) or Actions: Read-only (fine-grained)."),
    }],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{token}}",
        extra_headers: &[],
    },
    test: Some(TestRequest {
        url: "https://api.github.com/user",
        headers: &[
            ("Accept", "application/vnd.github+json"),
            ("X-GitHub-Api-Version", "2022-11-28"),
        ],
        success: "Token accepted by GitHub.",
        body: None,
    }),
    instance_url_field: None,
};

/// Linear personal API key. GraphQL-only, and the key is the Authorization
/// header as-is — a Bearer prefix is rejected by Linear for this key type.
const LINEAR: CredentialTypeDef = CredentialTypeDef {
    id: LINEAR_API,
    display_name: "Linear API Key",
    description: "A personal API key from Linear with access to the issues you want to show.",
    docs_url: Some("https://linear.app/settings/account/security"),
    fields: &[FieldDef {
        key: "apiKey",
        label: "API Key",
        kind: FieldKind::Password,
        required: true,
        placeholder: Some("lin_api_…"),
        help: Some(
            "Settings → Account → Security & access. The key is sent without a Bearer prefix.",
        ),
    }],
    auth: AuthKind::Static,
    inject: Injection::Header {
        name: "Authorization",
        value: "{{apiKey}}",
    },
    test: Some(TestRequest {
        url: "https://api.linear.app/graphql",
        headers: &[("Content-Type", "application/json")],
        success: "Key accepted by Linear.",
        body: Some(r#"{"query":"{ viewer { id } }"}"#),
    }),
    instance_url_field: None,
};

/// Notion internal integration secret. Bearer plus a constant `Notion-Version`
/// header — the API refuses every request that omits the version.
const NOTION: CredentialTypeDef = CredentialTypeDef {
    id: NOTION_API,
    display_name: "Notion",
    description: "An internal integration secret with access to the pages and databases you share with it.",
    docs_url: Some("https://www.notion.so/my-integrations"),
    fields: &[FieldDef {
        key: "token",
        label: "Internal Integration Secret",
        kind: FieldKind::Password,
        required: true,
        placeholder: Some("ntn_… / secret_…"),
        help: Some(
            "notion.so/my-integrations. Share each page or database with the integration — a token without shares sees nothing.",
        ),
    }],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{token}}",
        extra_headers: &[("Notion-Version", "2022-06-28")],
    },
    test: Some(TestRequest {
        url: "https://api.notion.com/v1/users/me",
        headers: &[],
        success: "Token accepted by Notion.",
        body: None,
    }),
    instance_url_field: None,
};

/// TMDB application read access token, not the v3 API key.
const TMDB: CredentialTypeDef = CredentialTypeDef {
    id: TMDB_API,
    display_name: "TMDB",
    description: "Movie search, posters and TMDB community ratings.",
    docs_url: Some("https://www.themoviedb.org/settings/api"),
    fields: &[FieldDef {
        key: "token",
        label: "API Read Access Token",
        kind: FieldKind::Password,
        required: true,
        placeholder: None,
        help: Some("TMDB account → Settings → API. Paste the API Read Access Token without the Bearer prefix, not the API key."),
    }],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{token}}",
        extra_headers: &[],
    },
    test: Some(TestRequest {
        url: "https://api.themoviedb.org/3/configuration",
        headers: &[],
        success: "Token accepted by TMDB.",
        body: None,
    }),
    instance_url_field: None,
};

/// n8n Public API: instance URL + API key. Auth is `X-N8N-API-KEY`, and the
/// host is whatever origin the person typed — cloud or self-hosted.
const N8N: CredentialTypeDef = CredentialTypeDef {
    id: N8N_API,
    display_name: "n8n",
    description: "An n8n instance URL and an API key with access to the workflows you want to show.",
    docs_url: Some("https://docs.n8n.io/api/authentication/"),
    fields: &[
        FieldDef {
            key: "origin",
            label: "Instance URL",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("https://n8n.example.com"),
            help: Some(
                "Cloud or self-hosted origin. A path prefix is kept; /api/v1 is the API root and is stripped.",
            ),
        },
        FieldDef {
            key: "apiKey",
            label: "API Key",
            kind: FieldKind::Password,
            required: true,
            placeholder: None,
            help: Some("Settings → n8n API. Sent as X-N8N-API-KEY; this file never sees the value."),
        },
    ],
    auth: AuthKind::Static,
    inject: Injection::Header {
        name: "X-N8N-API-KEY",
        value: "{{apiKey}}",
    },
    test: Some(TestRequest {
        url: "{{origin}}/api/v1/workflows?limit=1",
        headers: &[],
        success: "Key accepted by this n8n instance.",
        body: None,
    }),
    instance_url_field: Some("origin"),
};

/// Spotify: user-registered OAuth public client + PKCE, no client secret.
const SPOTIFY: CredentialTypeDef = CredentialTypeDef {
    id: SPOTIFY_OAUTH2,
    display_name: "Spotify",
    description: "Your own Spotify Developer app (Client ID), then sign in to connect the account.",
    docs_url: Some("https://developer.spotify.com/dashboard"),
    fields: &[FieldDef {
        key: "clientId",
        label: "Client ID",
        kind: FieldKind::Text,
        required: true,
        placeholder: Some("32-character client id"),
        help: Some(
            "Redirect URI exactly http://127.0.0.1:17444/callback — HTTP is allowed only for 127.0.0.1, not localhost. PKCE — no client secret.",
        ),
    }],
    auth: AuthKind::OAuth2AuthCode(AuthCodeDef {
        auth_url: "https://accounts.spotify.com/authorize",
        token_url: "https://accounts.spotify.com/api/token",
        // `user-read-playback-state` is what `/me/player/devices` needs, and it is
        // not implied by `user-modify-playback-state`: an account may control
        // playback without being allowed to see where it could play.
        //
        // A scope added here does NOT reach an account that is already
        // connected. Refreshing a token keeps the scopes it was issued with, so
        // the device list answers 403 until the person disconnects and connects
        // again — which is worth saying in the UI rather than debugging twice.
        scopes: "user-read-private user-read-playback-state user-read-currently-playing user-read-recently-played user-library-read user-top-read user-modify-playback-state playlist-read-private playlist-read-collaborative",
        client: ClientSource::Fields {
            id_key: "clientId",
            secret_key: None,
        },
        identity: Some(IdentityProbe {
            url: "https://api.spotify.com/v1/me",
            label_pointer: "/display_name",
            extras: &[],
        }),
        extra_auth_params: &[],
        loopback_port: Some(17444),
        loopback_path: Some("/callback"),
        extras: AuthCodeExtras::NONE,
    }),
    inject: Injection::Bearer {
        value: "{{accessToken}}",
        extra_headers: &[],
    },
    test: None,
    instance_url_field: None,
};

/// Fitbit through the Google Health API: Google shut the Fitbit Web API and
/// its OAuth endpoints down on 2026-10-30. The type id stays `fitbitOAuth2`
/// so existing widget bindings survive; the user swaps in a Google client and
/// signs in again (old Fitbit tokens cannot be carried over).
const FITBIT: CredentialTypeDef = CredentialTypeDef {
    id: FITBIT_OAUTH2,
    display_name: "Fitbit (Google Health)",
    description: "Your own Google Cloud OAuth Desktop client with the Google Health API, then sign in to connect the account.",
    docs_url: Some("https://developers.google.com/health/setup"),
    fields: &[
        FieldDef {
            key: "clientId",
            label: "Client ID",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("…apps.googleusercontent.com"),
            // Same 7-day note as Calendar; the linked-profile note because an
            // unlinked account signs in fine and then fails every request.
            help: Some(
                "A Desktop app client in a Google Cloud project with the Google Health API enabled and your account added as a test user. Your Google account must be linked in the Google Health app first. While the publishing status is Testing, Google ends the sign-in after 7 days.",
            ),
        },
        FieldDef {
            key: "clientSecret",
            label: "Client Secret",
            kind: FieldKind::Password,
            required: true,
            placeholder: None,
            help: Some("Encrypted for this user; never shown again after saving."),
        },
    ],
    auth: AuthKind::OAuth2AuthCode(AuthCodeDef {
        auth_url: "https://accounts.google.com/o/oauth2/v2/auth",
        token_url: "https://oauth2.googleapis.com/token",
        // health_metrics_and_measurements covers the night vitals (HRV,
        // resting HR, SpO2, breathing rate); profile the member-since date.
        // userinfo.email only names the connection in Settings.
        scopes: "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly https://www.googleapis.com/auth/googlehealth.sleep.readonly https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly https://www.googleapis.com/auth/googlehealth.profile.readonly https://www.googleapis.com/auth/userinfo.email",
        client: ClientSource::Fields {
            id_key: "clientId",
            secret_key: Some("clientSecret"),
        },
        identity: Some(IdentityProbe {
            url: "https://www.googleapis.com/oauth2/v2/userinfo",
            label_pointer: "/email",
            extras: &[],
        }),
        extra_auth_params: &[("access_type", "offline"), ("prompt", "consent")],
        loopback_port: None,
        loopback_path: None,
        extras: AuthCodeExtras::NONE,
    }),
    inject: Injection::Bearer {
        value: "{{accessToken}}",
        extra_headers: &[],
    },
    test: None,
    instance_url_field: None,
};

/// Cloudflare Workers AI: public account id + secret API token.
const CLOUDFLARE: CredentialTypeDef = CredentialTypeDef {
    id: CLOUDFLARE_WORKERS_AI,
    display_name: "Cloudflare Workers AI",
    description: "Account ID and an API token with the Workers AI permission.",
    docs_url: Some("https://dash.cloudflare.com/profile/api-tokens"),
    fields: &[
        FieldDef {
            key: "accountId",
            label: "Account ID",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("32-character account id"),
            help: Some("Cloudflare dashboard → Workers & Pages → Account ID."),
        },
        FieldDef {
            key: "apiToken",
            label: "API Token",
            kind: FieldKind::Password,
            required: true,
            placeholder: None,
            help: Some("Create a token with the Workers AI: Read permission."),
        },
    ],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{apiToken}}",
        extra_headers: &[],
    },
    test: Some(TestRequest {
        url: "https://api.cloudflare.com/client/v4/accounts/{{accountId}}",
        headers: &[],
        success: "Account and token accepted by Cloudflare.",
        body: None,
    }),
    instance_url_field: None,
};

/// Anthropic (Claude) API: one secret key, sent in `x-api-key`.
const ANTHROPIC: CredentialTypeDef = CredentialTypeDef {
    id: ANTHROPIC_API,
    display_name: "Anthropic (Claude) API",
    description: "An API key from the Anthropic Console with access to the Messages API.",
    docs_url: Some("https://console.anthropic.com/settings/keys"),
    fields: &[FieldDef {
        key: "apiKey",
        label: "API Key",
        kind: FieldKind::Password,
        required: true,
        placeholder: Some("sk-ant-…"),
        help: Some("Console → Settings → API keys. Billing must be enabled."),
    }],
    auth: AuthKind::Static,
    // Anthropic reads the key from x-api-key, not Authorization: Bearer.
    inject: Injection::Header {
        name: "x-api-key",
        value: "{{apiKey}}",
    },
    test: Some(TestRequest {
        url: "https://api.anthropic.com/v1/models",
        headers: &[("anthropic-version", "2023-06-01")],
        success: "Key accepted by Anthropic.",
        body: None,
    }),
    instance_url_field: None,
};

/// OpenAI API: one secret key, bearer auth.
const OPENAI: CredentialTypeDef = CredentialTypeDef {
    id: OPENAI_API,
    display_name: "OpenAI API",
    description: "An API key from the OpenAI platform with access to chat completions.",
    docs_url: Some("https://platform.openai.com/api-keys"),
    fields: &[FieldDef {
        key: "apiKey",
        label: "API Key",
        kind: FieldKind::Password,
        required: true,
        placeholder: Some("sk-…"),
        help: Some("Project keys work; the project needs a positive credit balance."),
    }],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{apiKey}}",
        extra_headers: &[],
    },
    test: Some(TestRequest {
        url: "https://api.openai.com/v1/models",
        headers: &[],
        success: "Key accepted by OpenAI.",
        body: None,
    }),
    instance_url_field: None,
};

/// ChatGPT plan sign-in ("Sign in with ChatGPT"): OpenAI's agent auth-code
/// flow. No fields: OpenAI registers the client during the first sign-in and
/// returns its id on the redirect. Requests carry the plan's access token.
/// Protocol: OpenAI's sign-in-with-chatgpt DevKit (`packages/local/src/oauth.ts`).
const OPENAI_CHATGPT_DEF: CredentialTypeDef = CredentialTypeDef {
    id: OPENAI_CHATGPT,
    display_name: "ChatGPT (sign in)",
    description: "Sign in with your ChatGPT Plus or Pro plan. No API key needed.",
    docs_url: Some("https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt"),
    fields: &[],
    auth: AuthKind::OAuth2AuthCode(AuthCodeDef {
        auth_url: "https://auth.openai.com/api/accounts/authorize",
        token_url: "https://auth.openai.com/api/accounts/oauth/token",
        scopes: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
        client: ClientSource::Dynamic {
            placeholder: "dynamic_agent_client",
        },
        // The account label comes from the id token's email (see auth_code).
        identity: None,
        extra_auth_params: &[],
        loopback_port: None,
        loopback_path: Some("/auth/callback"),
        extras: AuthCodeExtras {
            resource: Some("https://api.openai.com/v1"),
            send_host_id: true,
            name_hint: Some("Kavibay"),
            send_nonce: true,
            required_scope: Some("chatgpt.tokens.use.direct"),
        },
    }),
    inject: Injection::Bearer {
        value: "{{accessToken}}",
        extra_headers: &[],
    },
    test: None,
    instance_url_field: None,
};

/// DeepSeek API: one secret key, bearer auth.
const DEEPSEEK: CredentialTypeDef = CredentialTypeDef {
    id: DEEPSEEK_API,
    display_name: "DeepSeek API",
    description: "An API key from the DeepSeek platform with access to chat completions.",
    docs_url: Some("https://platform.deepseek.com/api_keys"),
    fields: &[FieldDef {
        key: "apiKey",
        label: "API Key",
        kind: FieldKind::Password,
        required: true,
        placeholder: Some("sk-…"),
        help: Some("Create a key on the DeepSeek platform. The account needs API credits."),
    }],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{apiKey}}",
        extra_headers: &[],
    },
    test: Some(TestRequest {
        url: "https://api.deepseek.com/models",
        headers: &[],
        success: "Key accepted by DeepSeek.",
        body: None,
    }),
    instance_url_field: None,
};

/// OpenRouter: one secret key, bearer auth, for every model it routes to.
const OPENROUTER: CredentialTypeDef = CredentialTypeDef {
    id: OPENROUTER_API,
    display_name: "OpenRouter API",
    description: "An OpenRouter API key. One key reaches the models of many vendors.",
    docs_url: Some("https://openrouter.ai/settings/keys"),
    fields: &[FieldDef {
        key: "apiKey",
        label: "API Key",
        kind: FieldKind::Password,
        required: true,
        placeholder: Some("sk-or-…"),
        help: Some("Create a key under Settings → Keys. Paid models need credits on the account."),
    }],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{apiKey}}",
        extra_headers: &[],
    },
    // `/models` answers without a key, so it would accept any input. This
    // endpoint describes the key itself and fails without a valid one.
    test: Some(TestRequest {
        url: "https://openrouter.ai/api/v1/key",
        headers: &[],
        success: "Key accepted by OpenRouter.",
        body: None,
    }),
    instance_url_field: None,
};

/// Google Calendar: user-registered OAuth Desktop client + consent flow.
const GOOGLE_CALENDAR: CredentialTypeDef = CredentialTypeDef {
    id: GOOGLE_CALENDAR_OAUTH2,
    display_name: "Google Calendar OAuth2",
    description: "Your own Google Cloud OAuth Desktop client, then sign in to connect the account.",
    docs_url: Some("https://console.cloud.google.com/apis/credentials"),
    fields: &[
        FieldDef {
            key: "clientId",
            label: "Client ID",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("…apps.googleusercontent.com"),
            // Without the 7-day note, the weekly sign-in a Testing client
            // forces looks like a Kavibay bug.
            help: Some(
                "A Desktop app client, with the Google Calendar API enabled and your account added as a test user. While its publishing status is Testing, Google ends the sign-in after 7 days; switch it to In production to stay connected.",
            ),
        },
        FieldDef {
            key: "clientSecret",
            label: "Client Secret",
            kind: FieldKind::Password,
            required: true,
            placeholder: None,
            help: Some("Encrypted for this user; never shown again after saving."),
        },
    ],
    auth: AuthKind::OAuth2AuthCode(AuthCodeDef {
        auth_url: "https://accounts.google.com/o/oauth2/v2/auth",
        token_url: "https://oauth2.googleapis.com/token",
        scopes: "https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email",
        client: ClientSource::Fields {
            id_key: "clientId",
            secret_key: Some("clientSecret"),
        },
        identity: Some(IdentityProbe {
            url: "https://www.googleapis.com/oauth2/v2/userinfo",
            label_pointer: "/email",
            extras: &[],
        }),
        // offline access + forced consent, so a refresh token is always issued.
        extra_auth_params: &[("access_type", "offline"), ("prompt", "consent")],
        loopback_port: None,
        loopback_path: None,
        extras: AuthCodeExtras::NONE,
    }),
    inject: Injection::Bearer {
        value: "{{accessToken}}",
        extra_headers: &[],
    },
    test: None,
    instance_url_field: None,
};

/// Tado: provider-published public client, device-code flow, no user fields.
const TADO: CredentialTypeDef = CredentialTypeDef {
    id: TADO_OAUTH2,
    display_name: "tado° Account",
    description: "Sign in at tado.com with the code shown here — no client registration needed.",
    docs_url: None,
    fields: &[],
    auth: AuthKind::OAuth2DeviceCode(DeviceCodeDef {
        device_url: "https://login.tado.com/oauth2/device_authorize",
        token_url: "https://login.tado.com/oauth2/token",
        scopes: "offline_access",
        client: ClientSource::BuiltIn {
            client_id: "1bb50063-6b0c-4d11-bd99-387f4a91cc46",
        },
        identity: Some(IdentityProbe {
            url: "https://my.tado.com/api/v2/me",
            label_pointer: "/email",
            // The zone API needs the home id; the UI shows the home name.
            extras: &[("homeId", "/homes/0/id"), ("homeName", "/homes/0/name")],
        }),
    }),
    inject: Injection::Bearer {
        value: "{{accessToken}}",
        extra_headers: &[],
    },
    test: None,
    instance_url_field: None,
};

/// Home Assistant: instance URL + long-lived access token. Usually a LAN
/// address over plain HTTP (`http://homeassistant.local:8123`), which the
/// broker allows only because the host comes from this credential.
const HOME_ASSISTANT: CredentialTypeDef = CredentialTypeDef {
    id: HOME_ASSISTANT_API,
    display_name: "Home Assistant",
    description: "Your Home Assistant address and a long-lived access token. One connection covers every entity it knows.",
    docs_url: Some("https://developers.home-assistant.io/docs/auth_api/#long-lived-access-token"),
    fields: &[
        FieldDef {
            key: "origin",
            label: "Home Assistant URL",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("http://homeassistant.local:8123"),
            help: Some(
                "The address you open Home Assistant at, without /api. A LAN address over http works; Nabu Casa remote URLs work too.",
            ),
        },
        FieldDef {
            key: "token",
            label: "Long-lived access token",
            kind: FieldKind::Password,
            required: true,
            placeholder: None,
            help: Some("Your profile in Home Assistant → Security → Long-lived access tokens → Create token."),
        },
    ],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{token}}",
        extra_headers: &[],
    },
    test: Some(TestRequest {
        url: "{{origin}}/api/",
        headers: &[],
        success: "Token accepted by Home Assistant.",
        body: None,
    }),
    instance_url_field: Some("origin"),
};

/// Generic web source: any JSON API or RSS/Atom feed the person points at,
/// without a dedicated connector. One connection per site; the widget picks
/// the path. Auth is optional and sent verbatim as `Authorization`.
const WEB_SOURCE_DEF: CredentialTypeDef = CredentialTypeDef {
    id: WEB_SOURCE,
    display_name: "Web source (JSON / RSS)",
    description: "Any JSON URL or RSS/Atom feed. Widgets read from this address only, with your optional Authorization header attached.",
    docs_url: None,
    fields: &[
        FieldDef {
            key: "origin",
            label: "Address",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("https://example.com/feed.xml"),
            help: Some(
                "A site, an API base or one feed. Widgets may read any path on this host. A query string (?key=…) is dropped here: let the widget add it as part of its path.",
            ),
        },
        FieldDef {
            key: "authorization",
            label: "Authorization header (optional)",
            kind: FieldKind::Password,
            required: false,
            placeholder: Some("Bearer … / Basic …"),
            help: Some("Sent as-is as the Authorization header to this host only. Leave empty for public URLs."),
        },
    ],
    auth: AuthKind::Static,
    inject: Injection::OptionalHeader {
        name: "Authorization",
        value: "{{authorization}}",
    },
    test: Some(TestRequest {
        url: "{{origin}}",
        headers: &[],
        success: "The address answered.",
        body: None,
    }),
    instance_url_field: Some("origin"),
};

/// Gmail: user-registered Google Desktop client, like Calendar. `gmail.modify`
/// covers reading, marking as read and drafting replies — not deleting.
const GMAIL: CredentialTypeDef = CredentialTypeDef {
    id: GMAIL_OAUTH2,
    display_name: "Gmail",
    description: "Your own Google Cloud OAuth Desktop client with the Gmail API, then sign in to connect the mailbox.",
    docs_url: Some("https://console.cloud.google.com/apis/credentials"),
    fields: &[
        FieldDef {
            key: "clientId",
            label: "Client ID",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("…apps.googleusercontent.com"),
            help: Some(
                "A Desktop app client, with the Gmail API enabled and your account added as a test user. The Calendar client works too once the Gmail API is enabled in its project. While its publishing status is Testing, Google ends the sign-in after 7 days.",
            ),
        },
        FieldDef {
            key: "clientSecret",
            label: "Client Secret",
            kind: FieldKind::Password,
            required: true,
            placeholder: None,
            help: Some("Encrypted for this user; never shown again after saving."),
        },
    ],
    auth: AuthKind::OAuth2AuthCode(AuthCodeDef {
        auth_url: "https://accounts.google.com/o/oauth2/v2/auth",
        token_url: "https://oauth2.googleapis.com/token",
        scopes: "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/userinfo.email",
        client: ClientSource::Fields {
            id_key: "clientId",
            secret_key: Some("clientSecret"),
        },
        identity: Some(IdentityProbe {
            url: "https://www.googleapis.com/oauth2/v2/userinfo",
            label_pointer: "/email",
            extras: &[],
        }),
        extra_auth_params: &[("access_type", "offline"), ("prompt", "consent")],
        loopback_port: None,
        loopback_path: None,
        extras: AuthCodeExtras::NONE,
    }),
    inject: Injection::Bearer {
        value: "{{accessToken}}",
        extra_headers: &[],
    },
    test: None,
    instance_url_field: None,
};

/// Todoist personal API token, Bearer, API v1.
const TODOIST: CredentialTypeDef = CredentialTypeDef {
    id: TODOIST_API,
    display_name: "Todoist",
    description: "Your personal Todoist API token with access to your tasks and projects.",
    docs_url: Some("https://app.todoist.com/app/settings/integrations/developer"),
    fields: &[FieldDef {
        key: "token",
        label: "API token",
        kind: FieldKind::Password,
        required: true,
        placeholder: None,
        help: Some("Todoist → Settings → Integrations → Developer → API token."),
    }],
    auth: AuthKind::Static,
    inject: Injection::Bearer {
        value: "{{token}}",
        extra_headers: &[],
    },
    test: Some(TestRequest {
        url: "https://api.todoist.com/api/v1/user",
        headers: &[],
        success: "Token accepted by Todoist.",
        body: None,
    }),
    instance_url_field: None,
};

/// Jira Cloud: site URL + account email + API token, sent as HTTP Basic.
const JIRA: CredentialTypeDef = CredentialTypeDef {
    id: JIRA_API,
    display_name: "Jira",
    description: "Your Jira Cloud site, account email and an API token.",
    docs_url: Some("https://id.atlassian.com/manage-profile/security/api-tokens"),
    fields: &[
        FieldDef {
            key: "origin",
            label: "Jira site",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("https://your-team.atlassian.net"),
            help: Some("The address of your Jira Cloud site."),
        },
        FieldDef {
            key: "email",
            label: "Account email",
            kind: FieldKind::Text,
            required: true,
            placeholder: Some("you@example.com"),
            help: Some("The email you sign in to Atlassian with."),
        },
        FieldDef {
            key: "apiToken",
            label: "API token",
            kind: FieldKind::Password,
            required: true,
            placeholder: None,
            help: Some("id.atlassian.com → Security → API tokens → Create API token (a classic token without scopes)."),
        },
    ],
    auth: AuthKind::Static,
    inject: Injection::Basic {
        user: "{{email}}",
        password: "{{apiToken}}",
    },
    test: Some(TestRequest {
        url: "{{origin}}/rest/api/3/myself",
        headers: &[("Accept", "application/json")],
        success: "Token accepted by Jira.",
        body: None,
    }),
    instance_url_field: Some("origin"),
};

/// Every known credential type, in display order.
pub const ALL: &[CredentialTypeDef] = &[
    GITHUB,
    LINEAR,
    NOTION,
    TMDB,
    N8N,
    SPOTIFY,
    FITBIT,
    CLOUDFLARE,
    ANTHROPIC,
    OPENAI,
    OPENAI_CHATGPT_DEF,
    DEEPSEEK,
    OPENROUTER,
    GOOGLE_CALENDAR,
    TADO,
    HOME_ASSISTANT,
    WEB_SOURCE_DEF,
    GMAIL,
    TODOIST,
    JIRA,
];

/// Looks up a type definition by id.
pub fn find(type_id: &str) -> Option<&'static CredentialTypeDef> {
    ALL.iter().find(|def| def.id == type_id)
}

/// Looks up a type definition, or reports an unknown id (fail closed).
pub fn require(type_id: &str) -> Result<&'static CredentialTypeDef, String> {
    find(type_id).ok_or_else(|| format!("unknown credential type: {type_id}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn type_ids_are_unique() {
        let mut seen = HashSet::new();
        for def in ALL {
            assert!(
                seen.insert(def.id),
                "duplicate credential type id: {}",
                def.id
            );
        }
    }

    #[test]
    fn field_keys_are_unique_within_a_type() {
        for def in ALL {
            let mut seen = HashSet::new();
            for field in def.fields {
                assert!(
                    seen.insert(field.key),
                    "duplicate field key {} in {}",
                    field.key,
                    def.id
                );
            }
        }
    }

    /// The OAuth client must reference fields the type actually declares —
    /// otherwise a flow would fail only at connect time, in front of the user.
    #[test]
    fn oauth_client_sources_reference_declared_fields() {
        for def in ALL {
            let client = match &def.auth {
                AuthKind::Static => continue,
                AuthKind::OAuth2AuthCode(auth) => auth.client,
                AuthKind::OAuth2DeviceCode(device) => device.client,
            };
            if let ClientSource::Fields { id_key, secret_key } = client {
                assert!(
                    def.field(id_key).is_some(),
                    "{}: {id_key} not declared",
                    def.id
                );
                if let Some(secret_key) = secret_key {
                    assert!(
                        def.field(secret_key).is_some(),
                        "{}: {secret_key} not declared",
                        def.id
                    );
                }
            }
        }
    }

    /// Injection templates may only reference declared fields or the synthetic
    /// `accessToken` (OAuth types only).
    #[test]
    fn injection_templates_reference_known_keys() {
        for def in ALL {
            for template in def.inject.templates() {
                // Which header or query param the template lands in does not
                // change which keys it may name.
                super::super::types::render_template(template, |key| {
                    if key == "accessToken" {
                        assert!(
                            def.auth.is_oauth(),
                            "{}: accessToken used by a non-OAuth type",
                            def.id
                        );
                        return Some(String::new());
                    }
                    assert!(def.field(key).is_some(), "{}: unknown key {key}", def.id);
                    Some(String::new())
                })
                .unwrap_or_else(|error| panic!("{}: {error}", def.id));
            }
        }
    }

    /// Test-request URLs may only reference declared fields (they run before a
    /// token exists for OAuth types).
    #[test]
    fn test_request_urls_reference_declared_fields() {
        for def in ALL {
            let Some(test) = def.test else { continue };
            super::super::types::render_template(test.url, |key| {
                assert!(def.field(key).is_some(), "{}: unknown key {key}", def.id);
                Some(String::new())
            })
            .unwrap_or_else(|error| panic!("{}: {error}", def.id));
        }
    }

    /// Same rule as the URL: a POST body may only name declared fields.
    #[test]
    fn test_request_bodies_reference_declared_fields() {
        for def in ALL {
            let Some(test) = def.test else { continue };
            let Some(body) = test.body else { continue };
            super::super::types::render_template(body, |key| {
                assert!(def.field(key).is_some(), "{}: unknown key {key}", def.id);
                Some(String::new())
            })
            .unwrap_or_else(|error| panic!("{}: {error}", def.id));
        }
    }

    /// Linear personal API keys fail if sent as `Authorization: Bearer …`.
    #[test]
    fn linear_personal_keys_are_not_bearer() {
        match require(LINEAR_API).unwrap().inject {
            Injection::Header { name, value } => {
                assert_eq!(name, "Authorization");
                assert_eq!(value, "{{apiKey}}");
            }
            _ => panic!("Linear personal API keys reject the Bearer prefix"),
        }
        let test = require(LINEAR_API)
            .unwrap()
            .test
            .expect("Linear has a connection test");
        assert!(
            test.body.is_some(),
            "Linear GraphQL cannot be probed with GET"
        );
    }

    /// Notion refuses every request without `Notion-Version`.
    #[test]
    fn notion_sends_bearer_and_version_header() {
        match require(NOTION_API).unwrap().inject {
            Injection::Bearer {
                value,
                extra_headers,
            } => {
                assert_eq!(value, "{{token}}");
                assert_eq!(extra_headers, &[("Notion-Version", "2022-06-28")]);
            }
            _ => panic!("Notion is Bearer plus Notion-Version, not a custom header or query"),
        }
        let test = require(NOTION_API)
            .unwrap()
            .test
            .expect("Notion has a connection test");
        assert!(
            test.body.is_none(),
            "Notion is probed with GET /v1/users/me"
        );
    }

    /// n8n authenticates with `X-N8N-API-KEY` and an instance URL, not Bearer.
    #[test]
    fn n8n_auth_is_api_key_header() {
        match require(N8N_API).unwrap().inject {
            Injection::Header { name, value } => {
                assert_eq!(name, "X-N8N-API-KEY");
                assert_eq!(value, "{{apiKey}}");
            }
            _ => panic!("n8n rejects Bearer and does not put the key in the query"),
        }
        let def = require(N8N_API).unwrap();
        assert_eq!(def.instance_url_field, Some("origin"));
        let test = def.test.expect("n8n has a connection test");
        assert!(
            test.url.starts_with("{{origin}}/api/v1/"),
            "the probe hits the typed instance, not a compiled host"
        );
    }

    /// Spotify is a public PKCE client: auth-code, no secret, Bearer access token.
    #[test]
    fn spotify_is_auth_code_pkce_without_secret() {
        let def = require(SPOTIFY_OAUTH2).unwrap();
        match def.auth {
            AuthKind::OAuth2AuthCode(auth) => {
                assert_eq!(auth.auth_url, "https://accounts.spotify.com/authorize");
                assert_eq!(auth.token_url, "https://accounts.spotify.com/api/token");
                match auth.client {
                    ClientSource::Fields {
                        id_key,
                        secret_key: None,
                    } => assert_eq!(id_key, "clientId"),
                    _ => panic!("Spotify must be a public client (no secret_key)"),
                }
                let identity = auth.identity.expect("Spotify names the connected account");
                assert_eq!(identity.url, "https://api.spotify.com/v1/me");
                assert_eq!(identity.label_pointer, "/display_name");
                assert!(
                    auth.scopes.contains("user-read-currently-playing")
                        && auth.scopes.contains("user-read-recently-played")
                        && auth.scopes.contains("user-library-read")
                        && auth.scopes.contains("user-top-read")
                        && auth.scopes.contains("user-modify-playback-state"),
                    "library and top-list scopes ship with the type, not as a later add-on"
                );
                assert_eq!(auth.loopback_port, Some(17444));
                assert_eq!(auth.loopback_path, Some("/callback"));
            }
            AuthKind::Static | AuthKind::OAuth2DeviceCode(_) => {
                panic!("Spotify must use the authorization-code flow")
            }
        }
        match def.inject {
            Injection::Bearer {
                value,
                extra_headers: _,
            } => assert_eq!(value, "{{accessToken}}"),
            _ => panic!("Spotify Web API is Bearer"),
        }
        assert!(
            def.test.is_none(),
            "OAuth types probe identity, not a static test"
        );
        assert!(def.instance_url_field.is_none());
        let help = def.fields[0]
            .help
            .expect("Spotify tells the user the redirect URI");
        assert!(
            help.contains("http://127.0.0.1:17444/callback"),
            "the help URI must match the pinned loopback, or the dashboard entry will not"
        );
    }

    /// Fitbit data now comes from the Google Health API, signed in through a
    /// Google Desktop client like Calendar's (any loopback port, offline access).
    #[test]
    fn fitbit_signs_in_through_google_health() {
        let def = require(FITBIT_OAUTH2).unwrap();
        match def.auth {
            AuthKind::OAuth2AuthCode(auth) => {
                assert_eq!(
                    auth.auth_url,
                    "https://accounts.google.com/o/oauth2/v2/auth"
                );
                assert_eq!(auth.token_url, "https://oauth2.googleapis.com/token");
                assert_eq!(auth.loopback_port, None);
                assert!(auth.extra_auth_params.contains(&("access_type", "offline")));
                match auth.client {
                    ClientSource::Fields {
                        id_key,
                        secret_key: Some(secret_key),
                    } => {
                        assert_eq!(id_key, "clientId");
                        assert_eq!(secret_key, "clientSecret");
                    }
                    _ => panic!("Google Desktop clients have a client secret"),
                }
                for scope in [
                    "activity_and_fitness",
                    "sleep",
                    "health_metrics_and_measurements",
                    "profile",
                ] {
                    let full =
                        format!("https://www.googleapis.com/auth/googlehealth.{scope}.readonly");
                    assert!(
                        auth.scopes.split(' ').any(|declared| declared == full),
                        "the provider reads {scope}"
                    );
                }
            }
            AuthKind::Static | AuthKind::OAuth2DeviceCode(_) => {
                panic!("Fitbit must use the authorization-code flow")
            }
        }
        match def.inject {
            Injection::Bearer {
                value,
                extra_headers: _,
            } => assert_eq!(value, "{{accessToken}}"),
            _ => panic!("the Google Health API is Bearer"),
        }
        assert!(def.test.is_none());
    }

    /// Self-hosted and per-site types keep the host in the credential, so the
    /// broker can match requests against it (`HostRule::FromCredential`).
    #[test]
    fn instance_url_types_declare_origin() {
        for id in [HOME_ASSISTANT_API, WEB_SOURCE, JIRA_API] {
            let def = require(id).unwrap();
            assert_eq!(def.instance_url_field, Some("origin"), "{id}");
            assert!(
                def.field("origin").is_some_and(|field| field.required),
                "{id}"
            );
        }
    }

    /// Jira Cloud wants Basic email:token; the web source sends auth only
    /// when the person typed one.
    #[test]
    fn jira_is_basic_and_web_source_auth_is_optional() {
        match require(JIRA_API).unwrap().inject {
            Injection::Basic { user, password } => {
                assert_eq!(user, "{{email}}");
                assert_eq!(password, "{{apiToken}}");
            }
            _ => panic!("Jira Cloud API tokens are HTTP Basic"),
        }
        let web = require(WEB_SOURCE).unwrap();
        assert!(matches!(web.inject, Injection::OptionalHeader { .. }));
        assert!(!web.field("authorization").unwrap().required);
    }

    #[test]
    fn oauth_types_declare_their_endpoints() {
        for def in ALL {
            match &def.auth {
                AuthKind::Static => {}
                AuthKind::OAuth2AuthCode(auth) => {
                    assert!(auth.auth_url.starts_with("https://"), "{}", def.id);
                    assert!(auth.token_url.starts_with("https://"), "{}", def.id);
                }
                AuthKind::OAuth2DeviceCode(device) => {
                    assert!(device.device_url.starts_with("https://"), "{}", def.id);
                    assert!(device.token_url.starts_with("https://"), "{}", def.id);
                }
            }
        }
    }

    #[test]
    fn require_rejects_unknown_ids() {
        assert!(require(GITHUB_PAT).is_ok());
        assert!(require("nope").is_err());
    }
}
