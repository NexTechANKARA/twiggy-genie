import { createMcpHandler, OAuthError, OAuthErrorCode, requireBearerAuth } from "@modelcontextprotocol/server";
import { buildMcpServer } from "@/lib/mcp";
import { findUserByToken, type User } from "@/services/users";

const authenticate = requireBearerAuth({
  verifier: {
    async verifyAccessToken(token) {
      const found = await findUserByToken(token);
      if (!found) throw new OAuthError(OAuthErrorCode.InvalidToken, "Unknown or expired token");
      return {
        token,
        clientId: found.user.id,
        scopes: [],
        expiresAt: Math.floor(found.expiresAt.getTime() / 1000),
        extra: { user: found.user },
      };
    },
  },
});

const mcp = createMcpHandler(({ authInfo }) => buildMcpServer(authInfo?.extra?.user as User));

async function handle(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  return auth instanceof Response ? auth : mcp.fetch(request, { authInfo: auth });
}

export { handle as DELETE, handle as GET, handle as POST };
