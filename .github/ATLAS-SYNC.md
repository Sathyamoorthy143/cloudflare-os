# Atlasppc automatic source synchronization

Source of truth: [Sathyamoorthy143/cloudflare-os](https://github.com/Sathyamoorthy143/cloudflare-os), branch `main`.

Destination: [Atlasppc/cloudfare-os](https://github.com/Atlasppc/cloudfare-os), branch `main`.

The **Sync Atlasppc repository** workflow runs for each push (including merged PRs) to source main and can also be run manually. It copies the Git commit history using a normal fast-forward push. It never force-pushes, deletes branches or copies GitHub Actions secrets. If Atlasppc has independent commits, synchronization stops until those changes are reconciled into source main. The workflow only runs in the source repository, even when its file is copied to Atlasppc. Existing Cloudflare deployments are unaffected.

## One-time authorization

Use an owner account on each repository. Generate a fresh Ed25519 key pair on a trusted local computer:

```powershell
$syncKey = Join-Path $HOME ".ssh\orbit-atlas-sync-ed25519"
New-Item -ItemType Directory -Path (Split-Path $syncKey) -Force | Out-Null
if (Test-Path $syncKey) { throw "Key already exists. Choose a new filename or use that key." }
ssh-keygen -t ed25519 -C "orbit-atlas-sync" -f $syncKey
```

At the two passphrase prompts press Enter (the automation has to run without interaction). Keep the private key protected. Use it exclusively for this repository.

1. Sign into Atlasppc and open its [Deploy keys settings](https://github.com/Atlasppc/cloudfare-os/settings/keys). Choose **Add deploy key**, use title `Orbit automatic sync`, paste the public key (run `Get-Content "$syncKey.pub" -Raw | Set-Clipboard`), check **Allow write access**, and save.
2. Sign into Sathyamoorthy143 and open [Actions secrets](https://github.com/Sathyamoorthy143/cloudflare-os/settings/secrets/actions). Create a repository secret named `ATLAS_SYNC_SSH_KEY`. Copy the private key directly to your clipboard with `Get-Content $syncKey -Raw | Set-Clipboard` and paste it into the secret value. Do not paste it into a chat, commit, issue or pull request. Save, then clear the clipboard (`Set-Clipboard -Value ""`). Keep or securely remove the local key after successful setup.
3. Open the [sync workflow](https://github.com/Sathyamoorthy143/cloudflare-os/actions/workflows/sync-atlasppc.yml), select **Run workflow**, select **main**, and run it. Confirm the successful summary and identical main commit hashes at both repositories.

The source Actions secret is used only by the SSH push step. The target deploy key grants Git write access to the target repository. To revoke synchronization, remove the target deploy key and the source secret. The workflow uses the pinned official GitHub Ed25519 host key. Follow [GitHub’s deploy key documentation](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) when rotating the key.

## What is synchronized

All tracked files and commits on main, including Orbit UI, RAG logic, README updates, tests and workflows. GitHub settings, Actions secrets, D1 data, Cloudflare deployment configuration, issues and other branches are separate. Target workflows remain subject to that repository's Actions settings and their own guards.

For routine changes, commit to source main or merge a pull request there. Avoid independent changes to target main. If the workflow reports divergence or branch protection, review the conflict/protection with the Atlasppc owner and reconcile safely. Do not use force push to fix it.
