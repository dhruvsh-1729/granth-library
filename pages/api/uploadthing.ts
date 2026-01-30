import { createRouteHandler } from "uploadthing/next-legacy";

import { uploadRouter } from "@/lib/uploadthing";

export default createRouteHandler({
  router: uploadRouter,
});
