import { route } from "@/lib/server/http";
import { requireIntegrationUser } from "@/lib/server/integration";

export const GET = route(async (req) => {
  const { user } = requireIntegrationUser(req);
  return {
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      name: user.name,
      avatar: user.avatar,
    },
  };
});
