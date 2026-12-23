"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { fileUrl, Pdf, supabase } from "../../lib/supabase";

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: "▦" },
  { id: "upload", label: "Upload PDF", icon: "↑" },
  { id: "notes", label: "Manage Notes", icon: "▤" },
  { id: "categories", label: "Categories", icon: "◈" },
  { id: "settings", label: "Settings", icon: "⚙" },
] as const;
const SECTIONS = ["Bihar Board 12th", "CUET"];
const CATEGORIES = ["Notes", "Previous Year Questions", "Assignments", "Resources"];

type View = (typeof NAV_ITEMS)[number]["id"];
type StudyMaterial = Pdf;

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function Admin() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [view, setView] = useState<View>("dashboard");
  const [editing, setEditing] = useState<StudyMaterial | null>(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadMaterials = useCallback(async () => {
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from("study_materials")
      .select("*")
      .order("created_at", { ascending: false });
    if (loadError) {
      setError(`Could not load study materials: ${loadError.message}`);
    } else {
      setError("");
      setMaterials((data || []) as StudyMaterial[]);
    }
    setLoading(false);
  }, []);

  const verifySession = useCallback(async (nextSession: Session | null) => {
    setSession(nextSession);
    setIsAdmin(false);
    setMaterials([]);
    if (!nextSession) {
      setAuthReady(true);
      return;
    }

    const { data, error: verifyError } = await supabase.rpc("is_admin");
    setAuthReady(true);
    if (verifyError) {
      const missingFunction = /could not find the function public\.is_admin/i.test(verifyError.message);
      const expiredSession = /jwt expired|invalid jwt|session/i.test(verifyError.message);
      setError(missingFunction
        ? "Admin access has not been configured in Supabase yet. Run the admin authorization migration, then try again."
        : expiredSession
          ? "Your session has expired. Please sign in again."
        : `Could not verify admin access: ${verifyError.message}`);
      return;
    }
    if (data !== true) {
      setError("This account does not have permission to manage study materials.");
      return;
    }

    setError("");
    setIsAdmin(true);
    await loadMaterials();
  }, [loadMaterials]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(`Could not restore your session: ${sessionError.message}`);
      void verifySession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      window.setTimeout(() => {
        if (active) void verifySession(nextSession);
      }, 0);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [verifySession]);

  const publishedCount = useMemo(
    () => materials.filter((material) => material.status === "published").length,
    [materials],
  );
  const draftCount = materials.length - publishedCount;
  const categories = useMemo(
    () => [...new Set(materials.map((material) => material.category).filter(Boolean))].sort(),
    [materials],
  );
  const filteredMaterials = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return materials.filter((material) =>
      [material.title, material.subject, material.category, material.board]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [materials, search]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim().toLowerCase();
    const password = String(form.get("password") || "");
    if (!email || !password) {
      setError("Enter your email address and password.");
      setSaving(false);
      return;
    }
    const { data, error: loginError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (loginError) {
      setError(loginError.message === "Invalid login credentials"
        ? "Email or password is incorrect. Confirm this user exists in Supabase Authentication and has a confirmed email."
        : `Could not sign in: ${loginError.message}`);
    } else {
      await verifySession(data.session);
    }
    setSaving(false);
  }

  async function saveMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get("file");
    const pdf = file instanceof File && file.size > 0 ? file : null;
    const title = String(values.get("title") || "").trim();
    const description = String(values.get("description") || "").trim();
    const category = String(values.get("category") || "").trim();
    const subject = String(values.get("subject") || "").trim();
    const board = String(values.get("board") || "").trim();
    const academicYear = String(values.get("academic_year") || "").trim();
    const section = String(values.get("section") || "").trim();
    const status = String(values.get("status"));

    if (!title || !category || !subject || !board || !academicYear || !section) {
      setError("Complete all required study material details.");
      return;
    }
    if (!editing && !pdf) {
      setError("Choose a PDF file to upload.");
      return;
    }
    if (pdf && (pdf.type !== "application/pdf" || pdf.size > MAX_FILE_SIZE)) {
      setError("Choose a PDF file that is 20 MB or smaller.");
      return;
    }
    if (status !== "published" && status !== "draft") {
      setError("Choose whether to publish this PDF or save it as a draft.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");
    let newPath: string | null = null;
    let saveNotice: string | null = null;
    try {
      if (pdf) {
        newPath = `${crypto.randomUUID()}.pdf`;
        const { error: uploadError } = await supabase.storage
          .from("study-materials")
          .upload(newPath, pdf, {
            contentType: "application/pdf",
            cacheControl: "3600",
            upsert: false,
          });
        if (uploadError) throw uploadError;
      }

      const metadata = {
        title,
        description: description || null,
        category,
        subject,
        board,
        academic_year: academicYear,
        section,
        status,
        ...(newPath ? { path: newPath } : {}),
      };
      const result = editing
        ? await supabase.from("study_materials").update(metadata).eq("id", editing.id).select("id").single()
        : await supabase.from("study_materials").insert({ ...metadata, path: newPath }).select("id").single();
      if (result.error) throw result.error;

      if (newPath && editing?.path) {
        const { error: cleanupError } = await supabase.storage
          .from("study-materials")
          .remove([editing.path]);
        if (cleanupError) {
          saveNotice = `Saved. The replaced PDF could not be removed: ${cleanupError.message}`;
        }
      }
      form.reset();
      setEditing(null);
      setMessage(saveNotice || (editing ? "Study material updated." : "PDF uploaded successfully."));
      setView("notes");
      await loadMaterials();
    } catch (saveError) {
      if (newPath) {
        const { error: cleanupError } = await supabase.storage
          .from("study-materials")
          .remove([newPath]);
        if (cleanupError) {
          setError(`Save failed and the uploaded file could not be cleaned up: ${cleanupError.message}`);
          setSaving(false);
          return;
        }
      }
      setError(`Could not save this PDF: ${saveError instanceof Error ? saveError.message : "Unexpected error."}`);
    }
    setSaving(false);
  }

  async function deleteMaterial(material: StudyMaterial) {
    if (!window.confirm(`Delete "${material.title}"? This cannot be undone.`)) return;
    setError("");
    setMessage("");
    const { error: deleteError } = await supabase
      .from("study_materials")
      .delete()
      .eq("id", material.id)
      .select("id")
      .single();
    if (deleteError) {
      setError(`Could not delete this study material: ${deleteError.message}`);
      return;
    }
    const { error: fileError } = await supabase.storage
      .from("study-materials")
      .remove([material.path]);
    setMessage(fileError
      ? `Record deleted, but its PDF could not be removed: ${fileError.message}`
      : "Study material deleted.");
    await loadMaterials();
  }

  async function setStatus(material: StudyMaterial, status: "published" | "draft") {
    const { error: updateError } = await supabase
      .from("study_materials")
      .update({ status })
      .eq("id", material.id)
      .select("id")
      .single();
    if (updateError) {
      setError(`Could not update publication status: ${updateError.message}`);
      return;
    }
    setMessage(status === "published" ? "PDF published." : "PDF saved as a draft.");
    await loadMaterials();
  }

  function startEditing(material: StudyMaterial) {
    setEditing(material);
    setView("upload");
    setError("");
    setMessage("");
  }

  if (!authReady || (session && !isAdmin && !error)) {
    return <main className="admin-auth-screen"><div className="admin-auth-card"><span className="admin-loader" />Checking admin access…</div></main>;
  }

  if (!session || !isAdmin) {
    return (
      <main className="admin-auth-screen">
        <form className="admin-auth-card" onSubmit={login}>
          <a className="admin-brand" href="/" aria-label="StudySetu home"><span className="bridge-mark" aria-hidden="true"><i /><i /><i /></span>Study<span>Setu</span></a>
          <p className="admin-eyebrow">STUDYSETU ADMIN</p>
          <h1>{session ? "Admin access required" : "Welcome back"}</h1>
          <p className="admin-auth-copy">{session ? "Sign in with an authorized administrator account to continue." : "Sign in to manage your study materials."}</p>
          {error && <p className="admin-alert" role="alert">{error}</p>}
          {!session && <>
            <label className="admin-field-label">Email address<input name="email" type="email" autoComplete="email" required /></label>
            <label className="admin-field-label">Password<input name="password" type="password" autoComplete="current-password" required /></label>
            <button className="admin-primary-button" disabled={saving}>{saving ? "Signing in…" : "Sign in to dashboard"}</button>
          </>}
          {session && <button className="admin-secondary-button" type="button" onClick={() => supabase.auth.signOut()}>Sign out</button>}
          <a className="admin-back-link" href="/">← Back to StudySetu</a>
        </form>
      </main>
    );
  }

  return (
    <div className="admin-app">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/" aria-label="StudySetu home">
          <span className="bridge-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>Study<span>Setu</span></span>
        </a>
        <div className="admin-workspace"><span className="admin-workspace-mark">S</span><span><strong>StudySetu</strong><small>Learning platform</small></span><b>⌄</b></div>
        <p className="admin-nav-caption">WORKSPACE</p>
        <nav className="admin-nav" aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => (
            <button key={item.id} className={view === item.id ? "is-active" : ""} onClick={() => { setView(item.id); setEditing(null); setError(""); setMessage(""); }}>
              <span className="admin-nav-icon" aria-hidden="true">{item.icon}</span>{item.label}
              {item.id === "notes" && <span className="admin-nav-count">{materials.length}</span>}
            </button>
          ))}
        </nav>
        <div className="admin-sidebar-bottom">
          <div className="admin-profile"><span>{(session.user.email || "A").slice(0, 1).toUpperCase()}</span><div><strong>Administrator</strong><small>{session.user.email}</small></div></div>
          <button className="admin-signout" onClick={() => supabase.auth.signOut()}>↪ <span>Sign out</span></button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar"><div><span className="admin-breadcrumb">Workspace</span><span className="admin-breadcrumb-divider">/</span><strong>{NAV_ITEMS.find((item) => item.id === view)?.label}</strong></div><div className="admin-topbar-right"><span className="admin-live-dot" /> All changes saved <span className="admin-avatar">{(session.user.email || "A").slice(0, 1).toUpperCase()}</span></div></header>
        <div className="admin-content">
          {error && <div className="admin-alert admin-alert-inline" role="alert">{error}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
          {message && <div className="admin-success" role="status">{message}<button onClick={() => setMessage("")} aria-label="Dismiss message">×</button></div>}

          {view === "dashboard" && <>
            <div className="admin-page-heading"><div><p className="admin-eyebrow">OVERVIEW</p><h1>Good to see you, Admin <span>✦</span></h1><p>Here’s what’s happening with your study library.</p></div><button className="admin-secondary-button" onClick={loadMaterials}>↻ <span>Refresh data</span></button></div>
            <section className="admin-stats" aria-label="Study material totals">
              <article className="admin-stat-card"><div className="admin-stat-top"><span>Total PDFs</span><i className="stat-icon stat-violet">▤</i></div><strong>{materials.length}</strong><small>Across your study library</small><span className="admin-stat-accent accent-violet" /></article>
              <article className="admin-stat-card"><div className="admin-stat-top"><span>Published</span><i className="stat-icon stat-green">✓</i></div><strong>{publishedCount}</strong><small>Visible to students</small><span className="admin-stat-accent accent-green" /></article>
              <article className="admin-stat-card"><div className="admin-stat-top"><span>Drafts</span><i className="stat-icon stat-orange">◷</i></div><strong>{draftCount}</strong><small>Only visible to admins</small><span className="admin-stat-accent accent-orange" /></article>
            </section>
            <section className="admin-section-card">
              <header className="admin-section-heading"><div><h2>Recent uploads</h2><p>Your latest additions to the library.</p></div><button className="admin-text-button" onClick={() => setView("notes")}>View all PDFs <span>→</span></button></header>
              {loading ? <div className="admin-empty">Loading study materials…</div> : materials.length === 0 ? <div className="admin-empty"><strong>Your library is ready for its first PDF.</strong><p>Upload notes or study resources to get started.</p><button className="admin-primary-button" onClick={() => setView("upload")}>↑ Upload a PDF</button></div> : <MaterialTable materials={materials.slice(0, 5)} onEdit={startEditing} onDelete={deleteMaterial} onStatus={setStatus} />}
            </section>
            <section className="admin-lower-grid"><article className="admin-tip-card"><span className="admin-tip-icon">✦</span><div><strong>Keep your library organized</strong><p>Add categories and academic details to help students find the right resource faster.</p></div><button onClick={() => setView("categories")}>Browse categories →</button></article><article className="admin-access-card"><span className="admin-access-check">✓</span><div><strong>Student access</strong><p>Published PDFs are available to everyone, no sign-in required.</p></div></article></section>
          </>}

          {view === "upload" && <section className="admin-form-page">
            <div className="admin-page-heading"><div><p className="admin-eyebrow">LIBRARY</p><h1>{editing ? "Edit study material" : "Upload a PDF"}</h1><p>{editing ? "Update the details or replace the attached PDF." : "Add a new learning resource to your StudySetu library."}</p></div></div>
            <form key={editing?.id || "new"} className="admin-editor-card" onSubmit={saveMaterial}>
              <div className="admin-editor-heading"><span className="admin-upload-symbol">↑</span><div><h2>PDF details</h2><p>Fields marked with <b>*</b> are required.</p></div></div>
              <label className="admin-dropzone"><input type="file" name="file" accept="application/pdf,.pdf" required={!editing} /><span className="admin-file-icon">PDF</span><strong>{editing ? "Replace the attached PDF (optional)" : "Choose a PDF to upload"}</strong><small>PDF format · Maximum file size 20 MB</small></label>
              {editing && <p className="admin-current-file">Current file: <a href={fileUrl(editing.path, `${editing.title}.pdf`)} target="_blank" rel="noreferrer">{editing.title}.pdf ↗</a></p>}
              <div className="admin-form-grid">
                <label className="admin-field-label admin-field-full">Title <b>*</b><input name="title" defaultValue={editing?.title || ""} placeholder="e.g. Class 12 Physics — Chapter 1" required maxLength={180} /></label>
                <label className="admin-field-label admin-field-full">Description<textarea name="description" defaultValue={editing?.description || ""} placeholder="A short overview to help students choose this resource" rows={3} /></label>
                <label className="admin-field-label">Category <b>*</b><select name="category" defaultValue={editing?.category || ""} required><option value="" disabled>Select a category</option>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}{editing?.category && !CATEGORIES.includes(editing.category) && <option>{editing.category}</option>}</select></label>
                <label className="admin-field-label">Subject <b>*</b><input name="subject" defaultValue={editing?.subject || ""} placeholder="e.g. Physics" required /></label>
                <label className="admin-field-label">Board / Exam <b>*</b><input name="board" defaultValue={editing?.board || ""} placeholder="e.g. Bihar Board" required /></label>
                <label className="admin-field-label">Academic year <b>*</b><input name="academic_year" defaultValue={editing?.academic_year || ""} placeholder="e.g. 2025–26" required /></label>
                <label className="admin-field-label">Study section <b>*</b><select name="section" defaultValue={editing?.section || ""} required><option value="" disabled>Select a section</option>{SECTIONS.map((section) => <option key={section}>{section}</option>)}</select></label>
              </div>
              <fieldset className="admin-publish-options"><legend>Publication</legend><label><input type="radio" name="status" value="published" defaultChecked={editing?.status === "published" || !editing} /><span><strong>Publish now</strong><small>Students can view and download this PDF.</small></span></label><label><input type="radio" name="status" value="draft" defaultChecked={editing?.status === "draft"} /><span><strong>Save as draft</strong><small>Only admins can see this resource.</small></span></label></fieldset>
              <div className="admin-form-actions"><button className="admin-secondary-button" type="button" onClick={() => { setEditing(null); setView("notes"); }}>Cancel</button><button className="admin-primary-button" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Upload PDF"}</button></div>
            </form>
          </section>}

          {view === "notes" && <section>
            <div className="admin-page-heading"><div><p className="admin-eyebrow">LIBRARY</p><h1>Manage notes</h1><p>Review, edit, publish, and organize your uploaded PDFs.</p></div><button className="admin-primary-button" onClick={() => { setEditing(null); setView("upload"); }}>＋ Upload PDF</button></div>
            <section className="admin-section-card admin-manage-card"><div className="admin-manage-toolbar"><div><h2>All study materials <span>{materials.length}</span></h2><p>Manage your learning resources</p></div><label className="admin-search"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PDFs…" /></label></div>
              {loading ? <div className="admin-empty">Loading study materials…</div> : filteredMaterials.length === 0 ? <div className="admin-empty"><strong>{materials.length ? "No matching PDFs found." : "No study materials yet."}</strong><p>{materials.length ? "Try another title, subject, category, or board." : "Upload your first PDF to get started."}</p></div> : <MaterialTable materials={filteredMaterials} onEdit={startEditing} onDelete={deleteMaterial} onStatus={setStatus} />}
            </section>
          </section>}

          {view === "categories" && <section>
            <div className="admin-page-heading"><div><p className="admin-eyebrow">ORGANIZATION</p><h1>Categories</h1><p>See how resources are grouped in your study library.</p></div><button className="admin-primary-button" onClick={() => { setEditing(null); setView("upload"); }}>＋ Add a PDF</button></div>
            <div className="admin-category-grid">{(categories.length ? categories : CATEGORIES).map((category, index) => {
              const count = materials.filter((material) => material.category === category).length;
              return <article className="admin-category-card" key={category}><span className={`admin-category-icon category-${index % 4}`}>{["▤", "◷", "✓", "✦"][index % 4]}</span><div><h2>{category}</h2><p>{count} {count === 1 ? "PDF" : "PDFs"}</p></div><span className="admin-category-arrow">→</span></article>;
            })}</div>
            <p className="admin-category-note">Categories are assigned to each PDF when you upload or edit it.</p>
          </section>}

          {view === "settings" && <section>
            <div className="admin-page-heading"><div><p className="admin-eyebrow">PREFERENCES</p><h1>Settings</h1><p>Account and library configuration.</p></div></div>
            <div className="admin-settings-card"><div className="admin-settings-icon">◎</div><div><p className="admin-eyebrow">ADMIN ACCOUNT</p><h2>Signed in securely</h2><p>{session.user.email}</p></div><button className="admin-secondary-button" onClick={() => supabase.auth.signOut()}>Sign out</button></div>
            <div className="admin-settings-card"><div className="admin-settings-icon settings-violet">▤</div><div><p className="admin-eyebrow">STORAGE</p><h2>Study materials</h2><p>PDF files are saved in the study-materials bucket. The Supabase service role key is not used in this dashboard.</p></div><span className="admin-setting-status">Public files</span></div>
          </section>}
        </div>
      </main>
    </div>
  );
}

function MaterialTable({ materials, onEdit, onDelete, onStatus }: {
  materials: StudyMaterial[];
  onEdit: (material: StudyMaterial) => void;
  onDelete: (material: StudyMaterial) => void;
  onStatus: (material: StudyMaterial, status: "published" | "draft") => void;
}) {
  return <div className="admin-table-scroll"><table className="admin-material-table"><thead><tr><th>STUDY MATERIAL</th><th>CATEGORY</th><th>BOARD / EXAM</th><th>STATUS</th><th>ADDED</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
    {materials.map((material) => <tr key={material.id}>
      <td><div className="admin-material-cell"><span className="admin-pdf-badge">PDF</span><span><strong>{material.title}</strong><small>{material.subject} · {material.academic_year}</small></span></div></td>
      <td>{material.category}</td><td>{material.board}</td>
      <td><span className={`admin-status-pill ${material.status === "published" ? "status-published" : "status-draft"}`}><i />{material.status}</span></td>
      <td>{formatDate(material.created_at)}</td>
      <td><div className="admin-row-actions"><button onClick={() => onEdit(material)} aria-label={`Edit ${material.title}`} title="Edit">✎</button><button onClick={() => onStatus(material, material.status === "published" ? "draft" : "published")} aria-label={material.status === "published" ? `Unpublish ${material.title}` : `Publish ${material.title}`} title={material.status === "published" ? "Unpublish" : "Publish"}>{material.status === "published" ? "◷" : "✓"}</button><button className="row-delete" onClick={() => onDelete(material)} aria-label={`Delete ${material.title}`} title="Delete">⌫</button></div></td>
    </tr>)}
  </tbody></table></div>;
}
