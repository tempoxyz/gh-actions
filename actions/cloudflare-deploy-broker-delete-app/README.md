# Cloudflare Deploy Broker: delete app

Delete a policy-free Worker owned by the calling repository and deployment ID.
The job needs `id-token: write`.

```yaml
- uses: tempoxyz/gh-actions/actions/cloudflare-deploy-broker-delete-app@main
  with:
    deployment-id: example-worker
    account-id: ${{ vars.ACCOUNT_ID }}
    worker-name: example-worker
    worker-tag: ${{ steps.deploy.outputs.worker-tag }}
```

Omit `worker-tag` for cleanup by verified ownership when no deployment receipt
is available. An absent Worker returns `deleted=false`. KV and D1 data are
retained by default. To permanently remove owned resources, supply the immutable
Worker tag and explicitly set `delete-owned-kv` or `delete-owned-d1` to `true`.
