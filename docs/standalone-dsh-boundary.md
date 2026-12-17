# Standalone DSH boundary

The Personal Assistant package is an independent DSH plugin. It may use only
public DSH plugin services and generic AgentEngine control-plane envelopes.

It must not import the AgentKit Studio package, refer to a Studio-only service,
or require Studio source paths at runtime. Studio is one possible DSH host; a
local DSH host, a packaged Host, and a cloud Runtime are valid independent
consumers.

The standalone boundary is checked by
`scripts/check-standalone-boundary.mjs`. DSH compatibility is tested against
the pinned `0.3.0-rc.2` public Session Controller and Connection contracts.

The local panel creates a separate `pa-local-computer` Session using the
Host's public preset, Session and conversation services. DSH supplies
`cua_run_code`, the native driver and app consent. Cloud Bot sessions use
their own tool policy and the Computer Broker even when CUA is enabled on
the same Host. Cloud deployments do not register the local preset.
