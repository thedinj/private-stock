# Sharing the app with someone outside the house over Tailscale

> **Status: parked 2026-12-10. Researched, not built.** Nothing is in the repo yet: no compose
> overlay, no `serve.json`, no tailnet policy.
>
> Before resuming, check:
>
> - **Per-library access.** It isn't built, so any account can reach every library, including the
>   Cellar's (CLAUDE.md, "Checking work on the dev server"). Of everything here, this is the one
>   that decides whether sharing is acceptable at all. Settle it first.
> - Whether the deployment still matches what is described below: the app published on loopback
>   `127.0.0.1:8842` in `docker/docker-compose.qnap.yml`, with Caddy in front from
>   `docker-compose.lan.yml` or `docker-compose.proxy.yml`.
> - Tailscale's current policy syntax (`grants`, `autogroup:shared`) and the `tailscale/tailscale`
>   image's environment variables (`TS_SERVE_CONFIG`, `TS_USERSPACE`). Both have changed before.
>
> Where to start: write `docker/docker-compose.tailscale.yml` as an overlay (below), then the
> tailnet policy, then share the node.

## The question

How do we let one person outside the LAN use private-stock without opening the rest of the
network to them? That rules out the NAS's admin UI, SMB, SSH and the other devices on the tailnet.

## The decision: Tailscale on the app, not on the NAS

There are three places Tailscale could go, and only one of them limits access to the app.

| Option                                 | What the other person can reach                                                                                                                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tailscale on the QNAP host             | The whole NAS: QTS admin, SMB, SSH, every published port. ACLs can narrow it, but the NAS is still on the tailnet.                                                                                        |
| Invite them as a member of our tailnet | Everything, under the default allow-all policy, until it is rewritten. One mistake in the policy exposes every device.                                                                                    |
| **A sidecar container, shared**        | **One node, which proxies to the app and nothing else.** In userspace mode it has no route into the LAN even if the policy were wrong. Their tailnet sees that one machine and none of our other devices. |

So: a `tailscale/tailscale` container in the compose project joins the tailnet as its own node
(`private-stock`). Tailscale Serve terminates HTTPS on it and proxies to the app over the compose
network. That node is then **shared** to the other person's tailnet. We don't invite them into ours.

## Plan

### 1. Compose overlay: `docker/docker-compose.tailscale.yml`

The overlay sits alongside the existing ones, like `lan.yml` and `proxy.yml`, and can be used with
either of them:

```yaml
services:
    tailscale:
        image: tailscale/tailscale:latest
        hostname: private-stock # → https://private-stock.<tailnet>.ts.net
        environment:
            - TS_AUTHKEY=${TS_AUTHKEY} # one-off key, pre-tagged tag:private-stock
            - TS_STATE_DIR=/var/lib/tailscale
            - TS_SERVE_CONFIG=/config/serve.json
            - TS_USERSPACE=true # no /dev/net/tun, no NET_ADMIN on the NAS
        volumes:
            - ./tailscale/state:/var/lib/tailscale
            - ./tailscale/serve.json:/config/serve.json:ro
        restart: unless-stopped
```

`docker/tailscale/serve.json`:

```json
{
    "TCP": { "443": { "HTTPS": true } },
    "Web": {
        "${TS_CERT_DOMAIN}:443": {
            "Handlers": { "/": { "Proxy": "http://private-stock:8842" } }
        }
    }
}
```

Serve proxies straight to the app over the compose network and doesn't go through Caddy. The
certificate is a real `*.ts.net` one, so the browser trusts it and no public port is needed.

The state directory holds the node's identity. Keep it out of git, and keep `TS_AUTHKEY` in
`docker/.env` with the other secrets.

### 2. Tailnet policy

Replace the default allow-all with explicit grants. Our own devices keep full access. Users who
accepted a share reach only HTTPS on the tagged app node:

```json
"tagOwners": { "tag:private-stock": ["autogroup:admin"] },
"grants": [
    { "src": ["autogroup:member"], "dst": ["*"],                 "ip": ["*"] },
    { "src": ["autogroup:shared"], "dst": ["tag:private-stock"], "ip": ["tcp:443"] }
]
```

### 3. Admin console

- **Disable key expiry** on the `private-stock` node. Otherwise it drops off the tailnet after 180
  days.
- Machines → private-stock → **Share**, and send the link. The other person accepts it into their
  own tailnet.

### 4. In the app

- Create an account for them with **no scopes**: not `admin`, not `delete`.
- Only do this once the per-library question at the top is settled.

## What to leave off

- **Funnel.** It makes the node public on the internet, which is the opposite of the point.
  Public exposure has its own path (`docker-compose.proxy.yml`, §12).
- **Subnet routes and exit node** on this node. Userspace mode also keeps the node from routing.

## Things specific to private-stock

### `trustedProxyHops`

Rate limiting and the logs identify a caller by `clientIpFrom` under `trustedProxyHops` (§12).
Every request that reaches port 8842 has come through exactly one proxy of ours, either Caddy or
Serve, so **1** is right for both paths. The `lan.yml` and `proxy.yml` overlays already set it.
Serve appends the caller's tailnet address (`100.x`) to `X-Forwarded-For`, and with one hop the
app takes that last entry. A forged header sent by the client sits earlier in the list and is
ignored.

Two things to verify once it's running:

- A tailnet visitor appears in the logs under their `100.x` address, not the sidecar's
  compose-network address.
- If the overlay is ever used on the bare `docker-compose.qnap.yml` (hops `0`), every tailnet
  visitor would share one identity for rate limiting. Run it alongside `lan.yml` or `proxy.yml`,
  or set the hop count in the overlay itself.

### HTTP/2

`lan.yml` exists mainly so the browser gets HTTP/2: a grid page over HTTP/1.1 queued for 854
seconds against 93 seconds of server time (§20). Serve terminates TLS, so it should offer HTTP/2,
but **check this in the browser's network panel before relying on it**. If it doesn't, point
Serve at Caddy instead of the app. That adds a hop (`trustedProxyHops` 2, and Caddy's
`X-Forwarded-For` handling to recheck).

### Casting

`castOrigin` is a LAN port, and the TV it sends to is on our LAN. A remote viewer's TV isn't, so
casting won't work for them. They can watch in the browser. Nothing needs changing, but the cast
button they see will fail, which is worth knowing before they ask.

### Bandwidth

Their traffic goes over the house uplink, directly when Tailscale can hole-punch and through a
DERP relay when it can't. Originals are large, and the NAS is already the bottleneck. If it
matters, watch for transcode jobs and storage load while they're watching.
