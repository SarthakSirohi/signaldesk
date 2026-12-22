# SignalDesk has its own MongoDB Atlas Local container

The pipeline's `mongo:8` container has no vector search, and the existing pipeline must stay unchanged. SignalDesk therefore uses a separate `mongodb/mongodb-atlas-local` container, which provides both `$vectorSearch` and `$search`. The cost is a second database using memory on a machine where Docker has about 8 GB.
