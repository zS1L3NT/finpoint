// Owns: how an AI app finds the sign-in: the two /.well-known/ documents and the 401 that names one of them.
// Invariants: the issuer is written the same way everywhere, since apps compare it letter by letter.

import {
	getOAuthProtectedResourceMetadataUrl,
	oauthMetadataResponse,
} from "@modelcontextprotocol/server"
import { openSite, type Site } from "@/mcp/access"
import { SCOPE } from "@/mcp/tokens"
import { pathConnect } from "@/routes"

export function handleMetadata(request: Request): Response {
	const site = openSite(request)
	const answer =
		site &&
		oauthMetadataResponse(request, {
			resourceServerUrl: new URL(site.resource),
			resourceName: "Finpoint",
			scopesSupported: [SCOPE],
			oauthMetadata: {
				issuer: site.origin,
				authorization_endpoint: `${site.origin}${pathConnect()}`,
				token_endpoint: `${site.resource}/token`,
				response_types_supported: ["code"],
				grant_types_supported: ["authorization_code", "refresh_token"],
				code_challenge_methods_supported: ["S256"],
				token_endpoint_auth_methods_supported: ["none"],
				client_id_metadata_document_supported: true,
				authorization_response_iss_parameter_supported: true,
				scopes_supported: [SCOPE],
			},
		})
	return answer || new Response(null, { status: 404 })
}

/** The WWW-Authenticate value that sends an app to sign in, or to refresh a token that no longer works. */
export const challenge = (site: Site, hadToken: boolean) =>
	[
		`Bearer resource_metadata="${getOAuthProtectedResourceMetadataUrl(new URL(site.resource))}"`,
		`scope="${SCOPE}"`,
		...(hadToken ? ['error="invalid_token"'] : []),
	].join(", ")
