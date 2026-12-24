// Development has no hashed chunks. The web build writes the sibling
// live-assets.ts for the Worker bundler, which resolves files before directories.
export const liveAssets: string[] = [];
