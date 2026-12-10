//! The manifest's rules, and the cases the window's tests once held.

use super::*;

const GOOD: &str = r#"{"id":"a.b","name":"A","version":"1.0.0","publisher":"a",
    "engines":{"textus":"^1.3.0"}}"#;

/// `GOOD` with `field` set to `value` (JSON), or removed when it's `None`.
fn with(field: &str, value: Option<&str>) -> String {
    let mut m: Value = serde_json::from_str(GOOD).unwrap();
    let o = m.as_object_mut().unwrap();
    match value {
        Some(v) => o.insert(field.into(), serde_json::from_str(v).unwrap()),
        None => o.remove(field),
    };
    m.to_string()
}

#[test]
fn the_shared_cases_are_judged_as_the_frontend_judges_them() {
    let cases: Value = serde_json::from_str(include_str!(
        "../../../../../src/panels/plugins/store/manifest-cases.json"
    ))
    .unwrap();
    let manifest = |extra: &Value| {
        let mut m = cases["base"].clone();
        for (k, v) in extra.as_object().unwrap() {
            m[k] = v.clone();
        }
        m.to_string()
    };
    for extra in cases["valid"].as_array().unwrap() {
        assert!(check(&manifest(extra)).is_ok(), "refused {extra}");
    }
    for extra in cases["invalid"].as_array().unwrap() {
        assert!(check(&manifest(extra)).is_err(), "took {extra}");
    }
}

/// The walk manifest-rules.test.ts makes over the same files: a rule
/// added to them is kept on both sides, or both fail.
#[test]
fn every_rule_between_fields_is_kept() {
    let cases: Value = serde_json::from_str(include_str!(
        "../../../../../src/panels/plugins/store/manifest-cases.json"
    ))
    .unwrap();
    let manifest = |extra: Value| {
        let mut m = cases["base"].clone();
        for (k, v) in extra.as_object().unwrap() {
            m[k] = v.clone();
        }
        m.to_string()
    };
    for rule in &RULES.desktop_only {
        let mut what = serde_json::json!({});
        if let Some(field) = &rule.field {
            what[field] = "x.js".into();
        }
        if let Some(p) = &rule.permission {
            what["permissions"] = serde_json::json!([p]);
        }
        let mut ios = what.clone();
        ios["platforms"] = serde_json::json!(["desktop", "ios"]);
        assert_eq!(check(&manifest(ios)), Err(rule.error.clone()));
        what["platforms"] = serde_json::json!(["desktop"]);
        assert_eq!(check(&manifest(what)), Ok(()));
    }
    for need in &RULES.contribution_needs {
        let example = &cases["contributions"][&need.contributes];
        assert!(!example.is_null(), "an example of {}", need.contributes);
        let contributes = serde_json::json!({ &need.contributes: [example] });
        assert_eq!(
            check(&manifest(serde_json::json!({ "contributes": contributes }))),
            Err(format!(
                "contributes.{} needs {}.",
                need.contributes, need.permission
            ))
        );
        let covering = LISTS
            .includes
            .iter()
            .filter(|(_, inc)| inc.contains(&need.permission))
            .map(|(p, _)| p.clone())
            .chain([need.permission.clone()]);
        for p in covering {
            let with = serde_json::json!({ "contributes": contributes, "permissions": [p] });
            assert_eq!(check(&manifest(with)), Ok(()), "{p}");
        }
    }
}

#[test]
fn a_permission_is_judged_as_the_frontend_judges_it() {
    let cases: Value = serde_json::from_str(include_str!(
        "../../../../../src/panels/plugins/store/permissions.json"
    ))
    .unwrap();
    let list =
        |key: &str| -> Vec<String> { serde_json::from_value(cases["hosts"][key].clone()).unwrap() };
    for p in LISTS.plain.iter().chain(&list("valid")) {
        assert!(is_permission(p), "{p}");
    }
    for p in list("invalid") {
        assert!(!is_permission(&p), "{p}");
    }
}

#[test]
fn a_complete_manifest_is_accepted() {
    assert!(check(GOOD).is_ok());
    assert!(check(&with(
        "permissions",
        Some(r#"["files.read","network:*.zotero.org:443"]"#)
    ))
    .is_ok());
    assert!(check(&with("main", Some(r#""dist/host.js""#))).is_ok());
    assert!(check(&with("main", Some(r#"["a.js","b.js"]"#))).is_ok());
    assert!(check(&with("version", Some(r#""2.0.0-beta.1""#))).is_ok());
}

#[test]
fn a_manifest_missing_what_it_must_name_is_refused() {
    for field in ["id", "version", "name", "publisher", "engines"] {
        assert!(check(&with(field, None)).is_err(), "{field}");
    }
    assert!(check("[]").is_err());
    assert!(check("not json").is_err());
    assert!(check(&with("description", Some(r#""""#))).is_err());
}

#[test]
fn ids_and_versions_keep_their_shape() {
    for id in [r#""A.b""#, r#""ab""#, r#""../x.y""#, r#""-a.b""#] {
        assert!(check(&with("id", Some(id))).is_err(), "{id}");
    }
    for v in [
        r#""1.0""#,
        r#""1.0.0.0""#,
        r#""v1.0.0""#,
        r#""1.0.0-""#,
        r#""1.0.0-a b""#,
    ] {
        assert!(check(&with("version", Some(v))).is_err(), "{v}");
    }
}

#[test]
fn embeds_need_files_read() {
    let embeds = |permissions: &str| {
        let mut m: Value = serde_json::from_str(GOOD).unwrap();
        let o = m.as_object_mut().unwrap();
        o.insert(
            "contributes".into(),
            serde_json::json!({"embeds": [{"id": "a.b.x", "targets": ["note"]}]}),
        );
        o.insert(
            "permissions".into(),
            serde_json::from_str(permissions).unwrap(),
        );
        check(&m.to_string())
    };
    assert_eq!(
        embeds("[]").unwrap_err(),
        "contributes.embeds needs files.read."
    );
    assert!(embeds(r#"["files.read"]"#).is_ok());
    // Writing includes reading, as everywhere else.
    assert!(embeds(r#"["files.write"]"#).is_ok());
}

#[test]
fn only_permissions_textus_has_can_be_asked_for() {
    for p in [
        "files.read",
        "background",
        "network:*",
        "network:api.x.org",
        "network:*.x.org",
        "network:localhost:8080",
    ] {
        assert!(is_permission(p), "{p}");
    }
    for p in [
        "root",
        "files.*",
        "network:",
        "network:x.org/path",
        "network:x.org:",
        "network:x.org:123456",
        "network:**.x.org",
    ] {
        assert!(!is_permission(p), "{p}");
    }
    assert!(check(&with("permissions", Some(r#"["shell"]"#))).is_err());
    assert!(check(&with("permissions", Some(r#"[1]"#))).is_err());
    assert!(check(&with("permissions", Some(r#""files.read""#))).is_err());
}

#[test]
fn background_work_stays_on_the_desktop() {
    assert!(check(&with("platforms", Some(r#"["desktop","ios"]"#))).is_ok());
    assert!(check(&with("platforms", Some(r#"["android"]"#))).is_err());
    let background = with("background", Some(r#""jobs.js""#));
    assert!(check(&background).is_ok());
    let mut m: Value = serde_json::from_str(&background).unwrap();
    m["platforms"] = serde_json::json!(["ios"]);
    assert!(check(&m.to_string()).is_err());
    let mut m: Value = serde_json::from_str(GOOD).unwrap();
    m["requires"] = serde_json::json!([{ "setting": "runInBackground" }]);
    m["platforms"] = serde_json::json!(["desktop", "ios"]);
    assert!(check(&m.to_string()).is_ok());
    assert!(check(&with("requires", Some(r#"[{"setting":"sudo"}]"#))).is_err());
}
