import { isAvatarPresetId } from "@vinty/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { AVATAR_PRESET_PNG } from "../lib/avatar-presets.js";

const files = new Map(
  Object.entries(AVATAR_PRESET_PNG).map(([id, base64]) => [`${id}.png`, Buffer.from(base64, "base64")]),
);

/** The illustrated avatars (D-070). Public, never change (a new picture gets a new id), so cached for a year. */
const avatarRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/v1/avatars/:file",
    { schema: { params: z.object({ file: z.string().max(20) }) } },
    async (request, reply) => {
      const { file } = request.params;
      const body = files.get(file);
      if (!body || !isAvatarPresetId(file.replace(/\.png$/, ""))) return reply.code(404).send();
      return (
        reply
          .header("Content-Type", "image/png")
          .header("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable")
          // Helmet allows same-site use only by default. The website lives on another address and shows these too.
          .header("Cross-Origin-Resource-Policy", "cross-origin")
          .send(body)
      );
    },
  );
};

export default avatarRoutes;
