---
id: human-approval-for-public-contracts
version: 4
status: active
---
External consumers rely on the supported entrypoints, inputs, outputs, errors, and behavior a project exposes. Changes to those contracts must preserve the compatibility and behavior the project promises, or update the approved plan in the same reviewed change. Routine contract changes within the approved plan are reviewed and remediated automatically. The reviewer must name the external surface, its consumers, and what changes; language-level visibility alone is not evidence that a contract is externally consumed. A contract has external consumers only once it is live: present on the repository's live ref (`live` in `.archflow/config.yaml`, the remote's main branch by default) and outside its prototype paths, or recorded as live in the approved plan or the review brief. A surface that exists only in unpushed or in-flight work has no consumers to keep compatible, so changing it in place needs no compatibility path. Review unchanged external behavior as context, not as a defect or a reason to request approval.
