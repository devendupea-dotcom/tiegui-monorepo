# Photo publication in the marketing site and portal

## Static images

Use a regular local clone and run `npm install` at its root before adding photos. The root prepare script installs a pre-commit hook in a normal Git checkout when the hook is vacant. A linked worktree, custom hooks path, existing hook or disabled install scripts needs the same step added to its pre-commit workflow. Run `node scripts/photo-privacy/staged.cjs check` from the repository root after staging changes in that case.

The Git check replaces only staged photo bytes under the two apps. The working file can still contain private metadata and show as modified. Keep masters outside the repository. To preview an already staged copy locally without overwriting a master, use a clean checkout of the sanitized commit. The repository is public. Browser uploads, remote editors, direct API commits and clients without the hook can publish source bytes before Vercel runs. Use a sanitized copy for those channels. No build script can retract prior Git history.

Both deployed apps run the same guard before Next builds and again before the build finishes. It checks public assets, image imports and generated static files. Supported JPEG, PNG and WebP images keep their compressed pixels, orientation and color profiles. The guard removes metadata including EXIF GPS, XMP, IPTC and comments. It rejects corrupt, ambiguous or unsupported files. For a rejected upload export a standard JPEG, PNG or WebP. Approved icons and plain SVG artwork have separate checks. Do not use a generic metadata-bearing SVG as a workaround.

The script only replaces files in disposable Vercel and GitHub Actions build directories. Local runs validate without rewriting the source tree. `local-baseline.json` lists exact digests of pre-existing, checked location-free files that would lose unrelated metadata. These files still go through the full cleanup on hosted builds. Never add new entries as a fix for a failed check.

## Portal images

The configured R2 bucket must remain private with no public mirror of the original keys. Upload grants are scoped PUTs. Job, visit, estimate and receipt originals stay in private storage. The authorized admin export remains a private snapshot and must be handled as such. A public logo uploaded directly through the branding form is sanitized before it is saved.

Only authorize a photo after the normal tenant, worker or share checks. Use `displayPhotoUrl` from `apps/portal/lib/photo-publication.ts` for outbound image links, including branding and estimate shares. It returns a sanitized data URL for inline photos or a 60-second signed GET for a private display object. Originals are never used as fallback URLs. The display key uses the source object key and ETag so a replacement upload cannot modify an earlier link. Only the server may write the `photo-display-v1/` prefix. Include the prefix in storage retention and deletion procedures. These disposable copies can be expired and regenerated. Increment the policy version and the logo cache namespace together when changing the sanitization policy.

Invoice PDFs use the same checks, then embed an oriented lossless PNG. The invoice remains usable when its logo cannot be verified. Unreadable photos, including HEIC unsupported by the installed decoder, stay private and have no display URL. Re-export them as JPEG for sharing. This process does not remove location information visible in pixels, captions, externally hosted media or non-photo documents and videos.

## Verification

Run `node --import tsx --test tests/photo-publication.test.mjs tests/worker-private-resource-scope.test.mjs tests/invoice-contract-delivery.test.mjs` from `apps/portal`. The fixtures are synthetic, with private storage and signing replaced in memory. Check deployment logs for successful photo guard results on both sides of the Next build. Verify the delivered bytes of previously identified static assets against the sanitized source without logging image contents or coordinates.
