import { prisma } from "@/lib/db";
import { processNextMcpGeneration } from "@/lib/autopilot/mcp-generation-worker";

processNextMcpGeneration()
  .catch(() => {
    console.error(JSON.stringify({ event: "mcp_generation_worker_failed" }));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
