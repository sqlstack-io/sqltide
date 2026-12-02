//! The project identity is the declared `name`; the directory name is a deprecated fallback.

use std::fs;
use std::path::PathBuf;

use crate::project_identity::{
    ProjectIdentity, declared_project_name, missing_project_name_warning, project_identity,
};

fn scratch_project(name: &str, config: Option<&str>) -> PathBuf {
    let root: PathBuf = std::env::temp_dir()
        .join(format!("sqltide-identity-{}-{name}", std::process::id()))
        .join(name);
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    if let Some(config) = config {
        fs::write(root.join("sqltide_project.toml"), config).unwrap();
    }
    root
}

#[test]
fn a_declared_name_is_the_identity() {
    assert_eq!(
        project_identity(Some("shop"), "checkout"),
        ProjectIdentity {
            identity: "shop".to_owned(),
            from_directory: false,
        }
    );
}

#[test]
fn a_missing_or_blank_name_falls_back_to_the_directory_name() {
    for declared in [None, Some(""), Some("   ")] {
        assert_eq!(
            project_identity(declared, "checkout"),
            ProjectIdentity {
                identity: "checkout".to_owned(),
                from_directory: true,
            }
        );
    }
}

#[test]
fn the_fallback_warning_names_the_directory_and_the_deprecation() {
    let warning: String = missing_project_name_warning("checkout");
    assert!(warning.contains("'checkout'"));
    assert!(warning.contains("will be required in a later release"));
    assert!(!warning.contains('\n'));
}

#[test]
fn reads_the_declared_name_from_the_project_config() {
    let root: PathBuf = scratch_project("orders_dir", Some("name = \"shop\"\n"));
    assert_eq!(declared_project_name(&root).as_deref(), Some("shop"));
    let nested: PathBuf = root.join("pipelines");
    fs::create_dir_all(&nested).unwrap();
    assert_eq!(declared_project_name(&nested).as_deref(), Some("shop"));
}

#[test]
fn no_config_or_no_name_declares_nothing() {
    let unnamed: PathBuf = scratch_project("unnamed_dir", Some("default_target = \"dev\"\n"));
    assert_eq!(declared_project_name(&unnamed), None);
    let missing: PathBuf = scratch_project("missing_dir", None);
    assert_eq!(declared_project_name(&missing), None);
}
