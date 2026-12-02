//! ClickHouse SQL rendering for SQLTide's adapter. Python keeps the adapter protocol, the
//! connection, and credential substitution; these functions only build SQL text.

pub mod audit;
pub mod comparison;
pub mod metadata;
pub mod realization;
pub mod redaction;
pub mod replay;
pub mod resources;
pub mod run_history;

/// One rendering request the adapter cannot express in ClickHouse.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapabilityError(pub String);
