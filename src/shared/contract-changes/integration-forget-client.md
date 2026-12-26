Adds `inf:integrations:forget-client`, which forgets the client file kept for an integration's next account, such as Google's, before that account signs in; the home drops the file's secret from Secrets and answers the integrations view.
A connected account's client is never reached by it.
A view's `ThisMac` says `forgetClient` when its home lists this change, and only then offers to remove the file; replacing it needs nothing new, since a kept file takes the place of the one before it.
