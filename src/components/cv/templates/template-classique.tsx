// ============================================================
// CVDirect — Modèle « Classique » : serif, une colonne
// ============================================================

import {
  Bullets,
  INK,
  INK_MUTED,
  INK_SOFT,
  HAIRLINE,
  SERIF_STACK,
  TemplateProps,
  formatPeriod,
} from "./shared";

function ClassicTitle({ children }: { children: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "10px",
        margin: "18px 0 10px",
      }}
    >
      <span style={{ flex: 1, height: "1px", background: HAIRLINE }} aria-hidden="true" />
      <span
        style={{
          fontVariant: "small-caps",
          letterSpacing: "0.14em",
          fontSize: "13px",
          fontWeight: 700,
          color: INK,
        }}
      >
        {children}
      </span>
      <span style={{ flex: 1, height: "1px", background: HAIRLINE }} aria-hidden="true" />
    </div>
  );
}

export function TemplateClassique({ data, accent }: TemplateProps) {
  const contactParts = [
    data.email,
    data.phone,
    [data.address, data.postalCode, data.city, data.country]
      .filter((part) => part.trim())
      .join(" "),
    data.website,
    data.linkedin,
  ].filter((part) => part.trim());

  return (
    <div
      style={{
        minHeight: "1123px",
        padding: "56px 62px",
        fontFamily: SERIF_STACK,
        color: INK,
      }}
    >
      {/* En-tête centré */}
      <header style={{ textAlign: "center" }}>
        <div style={{ fontSize: "26px", fontWeight: 700, letterSpacing: "0.02em", color: INK }}>
          {data.fullName}
        </div>
        {data.jobTitle.trim() ? (
          <div style={{ fontSize: "13px", fontStyle: "italic", color: INK_SOFT, marginTop: "4px" }}>
            {data.jobTitle}
          </div>
        ) : null}
        {/* Double filet sous l'en-tête */}
        <div
          style={{
            marginTop: "12px",
            borderTop: `1px solid ${INK}`,
            borderBottom: `3px double ${INK}`,
            height: "5px",
          }}
          aria-hidden="true"
        />
        {contactParts.length > 0 ? (
          <div
            style={{
              marginTop: "10px",
              fontSize: "11.5px",
              color: INK_SOFT,
              lineHeight: 1.6,
            }}
          >
            {contactParts.join(" • ")}
          </div>
        ) : null}
      </header>

      {data.summary.trim() ? (
        <section>
          <ClassicTitle>Profil</ClassicTitle>
          <p
            style={{
              fontSize: "12px",
              lineHeight: 1.6,
              color: INK_SOFT,
              margin: 0,
              textAlign: "justify",
            }}
          >
            {data.summary}
          </p>
        </section>
      ) : null}

      {data.experiences.length > 0 ? (
        <section>
          <ClassicTitle>Expériences professionnelles</ClassicTitle>
          {data.experiences.map((experience, index) => (
            <div
              key={experience.id}
              style={{ marginBottom: index === data.experiences.length - 1 ? 0 : "12px" }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "10px",
                }}
              >
                <div style={{ fontSize: "12.5px", fontWeight: 700, color: INK }}>
                  {experience.position}
                </div>
                <div style={{ fontSize: "11px", color: accent.hex, whiteSpace: "nowrap" }}>
                  {formatPeriod(experience.startDate, experience.endDate, experience.current)}
                </div>
              </div>
              <div style={{ fontSize: "12px", color: INK_SOFT, marginTop: "2px" }}>
                {experience.company}
                {experience.city ? ` — ${experience.city}` : ""}
              </div>
              <Bullets text={experience.description} marker="square" />
            </div>
          ))}
        </section>
      ) : null}

      {data.education.length > 0 ? (
        <section>
          <ClassicTitle>Formation</ClassicTitle>
          {data.education.map((item, index) => (
            <div
              key={item.id}
              style={{ marginBottom: index === data.education.length - 1 ? 0 : "10px" }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "10px",
                }}
              >
                <div style={{ fontSize: "12.5px", fontWeight: 700, color: INK }}>{item.degree}</div>
                <div style={{ fontSize: "11px", color: accent.hex, whiteSpace: "nowrap" }}>
                  {formatPeriod(item.startDate, item.endDate, false)}
                </div>
              </div>
              <div style={{ fontSize: "12px", color: INK_SOFT, marginTop: "2px" }}>
                {item.school}
                {item.city ? ` — ${item.city}` : ""}
              </div>
              <Bullets text={item.description} marker="square" />
            </div>
          ))}
        </section>
      ) : null}

      {data.skills.length > 0 || data.languages.length > 0 ? (
        <section>
          <ClassicTitle>Compétences et langues</ClassicTitle>
          <div
            style={{
              columnCount: 2,
              columnGap: "28px",
              fontSize: "12px",
              color: INK_SOFT,
              lineHeight: 1.7,
            }}
          >
            {data.skills.map((skill) => (
              <div key={skill.id}>{skill.name}</div>
            ))}
            {data.languages.map((language) => (
              <div key={language.id}>
                {language.name}
                {language.level ? (
                  <span style={{ color: INK_MUTED }}> — {language.level}</span>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {data.certifications.length > 0 ? (
        <section>
          <ClassicTitle>Certifications</ClassicTitle>
          <div style={{ fontSize: "12px", color: INK_SOFT, lineHeight: 1.7 }}>
            {data.certifications.map((certification) => (
              <div key={certification.id}>
                <strong style={{ color: INK, fontWeight: 700 }}>{certification.name}</strong>
                {certification.issuer ? ` — ${certification.issuer}` : ""}
                {certification.year ? (
                  <span style={{ color: accent.hex }}> ({certification.year})</span>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {data.interests.length > 0 ? (
        <section>
          <ClassicTitle>Centres d&apos;intérêt</ClassicTitle>
          <div style={{ fontSize: "12px", color: INK_SOFT }}>
            {data.interests.map((interest) => interest.name).join(" • ")}
          </div>
        </section>
      ) : null}
    </div>
  );
}
