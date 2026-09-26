// ============================================================
// CVDirect — Modèle « Minimal » : épuré, filets fins
// ============================================================

import {
  Bullets,
  HAIRLINE,
  INK,
  INK_MUTED,
  INK_SOFT,
  SANS_STACK,
  TemplateProps,
  formatPeriod,
} from "./shared";

export function TemplateMinimal({ data }: TemplateProps) {
  const contactParts = [
    [data.address, data.postalCode, data.city, data.country].filter((p) => p.trim()).join(" "),
    data.phone,
    data.email,
    data.website,
    data.linkedin,
  ].filter((part) => part.trim());

  return (
    <div
      style={{
        minHeight: "1123px",
        padding: "48px 52px",
        fontFamily: SANS_STACK,
        color: INK_SOFT,
      }}
    >
      <header style={{ marginBottom: "8px" }}>
        <div
          style={{
            fontSize: "24px",
            fontWeight: 300,
            letterSpacing: "0.06em",
            color: INK,
          }}
        >
          {data.fullName}
        </div>
        {data.jobTitle.trim() ? (
          <div
            style={{
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.2em",
              color: INK_MUTED,
              marginTop: "6px",
            }}
          >
            {data.jobTitle}
          </div>
        ) : null}
        {contactParts.length > 0 ? (
          <div style={{ fontSize: "11px", color: INK_MUTED, marginTop: "8px", lineHeight: 1.6 }}>
            {contactParts.join("  ·  ")}
          </div>
        ) : null}
      </header>

      {data.summary.trim() ? (
        <section>
          <MinimalTitle>Profil</MinimalTitle>
          <p style={{ fontSize: "12px", lineHeight: 1.65, color: INK_SOFT, margin: 0 }}>
            {data.summary}
          </p>
        </section>
      ) : null}

      {data.experiences.length > 0 ? (
        <section>
          <MinimalTitle>Expériences</MinimalTitle>
          {data.experiences.map((experience, index) => (
            <div
              key={experience.id}
              style={{ marginBottom: index === data.experiences.length - 1 ? 0 : "16px" }}
            >
              <div style={{ fontSize: "12.5px", fontWeight: 600, color: INK }}>
                {experience.position}
              </div>
              <div style={{ fontSize: "11.5px", color: INK_MUTED, marginTop: "2px" }}>
                {experience.company}
                {experience.city ? ` · ${experience.city}` : ""}
                {formatPeriod(experience.startDate, experience.endDate, experience.current)
                  ? ` — ${formatPeriod(experience.startDate, experience.endDate, experience.current)}`
                  : ""}
              </div>
              <Bullets text={experience.description} marker="none" />
            </div>
          ))}
        </section>
      ) : null}

      {data.education.length > 0 ? (
        <section>
          <MinimalTitle>Formation</MinimalTitle>
          {data.education.map((item, index) => (
            <div
              key={item.id}
              style={{ marginBottom: index === data.education.length - 1 ? 0 : "12px" }}
            >
              <div style={{ fontSize: "12.5px", fontWeight: 600, color: INK }}>{item.degree}</div>
              <div style={{ fontSize: "11.5px", color: INK_MUTED, marginTop: "2px" }}>
                {item.school}
                {item.city ? ` · ${item.city}` : ""}
                {formatPeriod(item.startDate, item.endDate, false)
                  ? ` — ${formatPeriod(item.startDate, item.endDate, false)}`
                  : ""}
              </div>
              <Bullets text={item.description} marker="none" />
            </div>
          ))}
        </section>
      ) : null}

      {data.skills.length > 0 ? (
        <section>
          <MinimalTitle>Compétences</MinimalTitle>
          <div style={{ fontSize: "12px", color: INK_SOFT, lineHeight: 1.7 }}>
            {data.skills.map((skill) => skill.name).join(", ")}
          </div>
        </section>
      ) : null}

      {data.languages.length > 0 ? (
        <section>
          <MinimalTitle>Langues</MinimalTitle>
          <div style={{ fontSize: "12px", color: INK_SOFT, lineHeight: 1.7 }}>
            {data.languages
              .map((language) =>
                language.level ? `${language.name} (${language.level})` : language.name,
              )
              .join(", ")}
          </div>
        </section>
      ) : null}

      {data.certifications.length > 0 ? (
        <section>
          <MinimalTitle>Certifications</MinimalTitle>
          <div style={{ fontSize: "12px", color: INK_SOFT, lineHeight: 1.7 }}>
            {data.certifications
              .map((certification) =>
                [certification.name, certification.issuer, certification.year]
                  .filter((part) => part.trim())
                  .join(" — "),
              )
              .join(", ")}
          </div>
        </section>
      ) : null}

      {data.interests.length > 0 ? (
        <section>
          <MinimalTitle>Centres d&apos;intérêt</MinimalTitle>
          <div style={{ fontSize: "12px", color: INK_SOFT }}>{data.interests.map((i) => i.name).join(", ")}</div>
        </section>
      ) : null}
    </div>
  );
}

function MinimalTitle({ children }: { children: string }) {
  return (
    <div
      style={{
        fontSize: "11px",
        textTransform: "uppercase",
        letterSpacing: "0.15em",
        color: INK_MUTED,
        paddingTop: "14px",
        paddingBottom: "8px",
        marginBottom: "10px",
        borderBottom: `1px solid ${HAIRLINE}`,
      }}
    >
      {children}
    </div>
  );
}
