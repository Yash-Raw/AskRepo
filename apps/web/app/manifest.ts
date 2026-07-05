import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    background_color: "#0f1117",
    description: "AskRepo chat workspace",
    display: "standalone",
    icons: [
      {
        sizes: "501x498",
        src: "/icon.png",
        type: "image/png",
      },
    ],
    lang: "en",
    name: "AskRepo",
    short_name: "AskRepo",
    start_url: "/",
    theme_color: "#0f1117",
  };
}
