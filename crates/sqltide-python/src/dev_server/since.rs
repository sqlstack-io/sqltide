//! When a part of the server entered the health state it is in now.

use pyo3::prelude::*;

use super::support::attr;
use crate::py_kwargs;

/// The time a part's health state last changed, kept while the state keeps its name.
#[derive(Default)]
pub(crate) struct Since {
    state: Option<String>,
    at: Option<Py<PyAny>>,
}

impl Since {
    /// Note the state a part is in at `now`. The held time moves only when the state's name changes.
    pub(crate) fn note(&mut self, state: &str, now: Py<PyAny>) {
        if self.state.as_deref() != Some(state) {
            self.state = Some(state.to_owned());
            self.at = Some(now);
        }
    }

    /// When the part entered its current state, or `None` before any state was noted.
    pub(crate) fn at(&self, py: Python<'_>) -> Option<Py<PyAny>> {
        self.at.as_ref().map(|at| at.clone_ref(py))
    }
}

/// The health state a scheduler's state belongs to. A tick moves between idle, due and running
/// many times a minute, and all of those are `working`. A scheduler that failed stays
/// `backing_off` while it retries, until a tick succeeds.
pub(crate) fn scheduler_health(state: &str) -> &'static str {
    match state {
        "BACKING_OFF" => "backing_off",
        "BLOCKED" => "blocked",
        "DISABLED" => "disabled",
        "STANDBY" => "standby",
        _ => "working",
    }
}

/// The current UTC time as an ISO 8601 string with whole seconds.
pub(crate) fn utc_now(py: Python<'_>) -> PyResult<Py<PyAny>> {
    Ok(attr(py, "datetime", "datetime")?
        .call_method(
            "now",
            (),
            Some(&py_kwargs!(py; tz = attr(py, "datetime", "UTC")?)?),
        )?
        .call_method(
            "isoformat",
            (),
            Some(&py_kwargs!(py; timespec = "seconds")?),
        )?
        .unbind())
}
