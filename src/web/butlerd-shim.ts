// Browser-safe re-export of @itchio/butlerd/lib/support only.
// The package root pulls in ./instance and ./client (Node child_process/net),
// so the web build aliases "@itchio/butlerd" here to keep zero Node builtins.
export * from "@itchio/butlerd/lib/support";
