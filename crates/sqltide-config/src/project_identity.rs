//! The project identity that keys run history, run events and quality status: the declared
//! `name`, with the project directory name as a deprecated fallback when no name is declared.

use std::fs;
use std::path::{Path, PathBuf};

use crate::project::{PROJECT_CONFIG_FILE_NAME, find_project_configuration_dir};
use crate::project_rename::project_identity_keys;

/// The one-line warning printed when a project declares no `name`.
#[must_use]
pub fn missing_project_name_warning(directory_name: &str) -> String {
    format!(
        "Warning: {PROJECT_CONFIG_FILE_NAME} declares no 'name', so the project directory name \
         '{directory_name}' identifies this project's run history. 'name' will be required in a \
         later release; declare it to keep history across directory renames."
    )
}

/// The project identity and whether it fell back to the directory name.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProjectIdentity {
    pub identity: String,
    pub from_directory: bool,
}

/// The declared name when it is non-empty after trimming, else the directory name.
#[must_use]
pub fn project_identity(declared_name: Option<&str>, directory_name: &str) -> ProjectIdentity {
    match declared_name.map(str::trim).filter(|name| !name.is_empty()) {
        Some(name) => ProjectIdentity {
            identity: name.to_owned(),
            from_directory: false,
        },
        None => ProjectIdentity {
            identity: directory_name.to_owned(),
            from_directory: true,
        },
    }
}

/// The `name` the project config of `project_dir` declares, or `None` when there is no readable
/// project config or it declares no string `name`.
#[must_use]
pub fn declared_project_name(project_dir: &Path) -> Option<String> {
    let config_dir: PathBuf = find_project_configuration_dir(project_dir)?;
    let text: String = fs::read_to_string(config_dir.join(PROJECT_CONFIG_FILE_NAME)).ok()?;
    project_identity_keys(&text).ok()?.name
}
