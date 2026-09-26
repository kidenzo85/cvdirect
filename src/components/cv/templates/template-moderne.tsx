// ============================================================
// CVDirect — Modèle « Moderne » : barre latérale colorée
// ============================================================

import {
  Bullets,
  CONTACT_ICONS,
  ContactLine,
  INK,
  INK_MUTED,
  INK_SOFT,
  SANS_STACK,
  SectionTitle,
  SkillBar,
  TemplateProps,
  formatPeriod,
  initials,
  withAlpha,
} from "./shared";

export function TemplateModerne({ data, accent }: TemplateProps) {
  const location = [data.city, data.country].filter((part) => part.trim()).join(", ");
  const addressLine = [data.address, data.postalCode, location]
    .filter((part) => part.trim())
    .join(" ");

  const hasSidebarExtras =
    data.skills.length > 0 || data.languages.length > 0 || data.interests.length > 0;

  return (
    <div
      style={{
        display: "flex",
        minHeight: "1123px",
        fontFamily: SANS_STACK,
        color: INK,
      }}
    >
      {/* Barre latérale */}
      <aside
        style={{
          width: "250px",
          flexShrink: 0,
          background: withAlpha(accent.soft, 0.4),
          padding: "28px 22px",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {initials(data.fullName) ? (
          <div
            aria-hidden="true"
            style={{
              width: "84px",
              height: "84px",
              borderRadius: "50%",
              background: accent.hex,
              color: "#ffffff",
              fontSize: "28px",
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: "16px",
            }}
          >
            {initials(data.fullName)}
          </div>
        ) : null}

        <div style={{ fontSize: "22px", fontWeight: 700, lineHeight: 1.15, color: INK }}>
          {data.fullName}
        </div>
        {data.jobTitle.trim() ? (
          <div
            style={{
              fontSize: "12px",
              fontWeight: 600,
              color: accent.hex,
              marginTop: "4px",
              marginBottom: "18px",
            }}
          >
            {data.jobTitle}
          </div>
        ) : null}

        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <ContactLine icon={CONTACT_ICONS.mail} text={data.email} iconColor={accent.hex} />
          <ContactLine icon={CONTACT_ICONS.phone} text={data.phone} iconColor={accent.hex} />
          <ContactLine icon={CONTACT_ICONS.mapPin} text={addressLine} iconColor={accent.hex} />
          <ContactLine icon={CONTACT_ICONS.globe} text={data.website} iconColor={accent.hex} />
          <ContactLine icon={CONTACT_ICONS.linkedin} text={data.linkedin} iconColor={accent.hex} />
        </div>

        {data.skills.length > 0 ? (
          <div style={{ marginTop: "22px" }}>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                color: INK_SOFT,
                marginBottom: "10px",
              }}
            >
              Compétences
            </div>
            {data.skills.map((skill) => (
              <SkillBar key={skill.id} name={skill.name} level={skill.level} accent={accent} />
            ))}
          </div>
        ) : null}

        {data.languages.length > 0 ? (
          <div style={{ marginTop: "22px" }}>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                color: INK_SOFT,
                marginBottom: "8px",
              }}
            >
              Langues
            </div>
            {data.languages.map((language) => (
              <div key={language.id} style={{ fontSize: "11.5px", color: INK_SOFT, lineHeight: 1.5 }}>
                <strong style={{ color: INK, fontWeight: 600 }}>{language.name}</strong>
                {language.level ? <span style={{ color: INK_MUTED }}> — {language.level}</span> : null}
              </div>
            ))}
          </div>
        ) : null}

        {data.interests.length > 0 ? (
          <div style={{ marginTop: "22px" }}>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                color: INK_SOFT,
                marginBottom: "8px",
              }}
            >
              Centres d&apos;intérêt
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
              {data.interests.map((interest) => (
                <span
                  key={interest.id}
                  style={{
                    fontSize: "10.5px",
                    color: INK_SOFT,
                    border: `1px solid ${withAlpha(accent.hex, 0.35)}`,
                    borderRadius: "999px",
                    padding: "2px 8px",
                    background: "#ffffff",
                  }}
                >
                  {interest.name}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {hasSidebarExtras ? null : <div style={{ flex: 1 }} />}
      </aside>

      {/* Colonne principale */}
      <div style={{ flex: 1, padding: "34px 30px", minWidth: 0 }}>
        {data.summary.trim() ? (
          <section style={{ marginBottom: "20px" }}>
            <SectionTitle accent={accent}>Profil</SectionTitle>
            <p style={{ fontSize: "12.5px", lineHeight: 1.55, color: INK_SOFT, margin: 0 }}>
              {data.summary}
            </p>
          </section>
        ) : null}

        {data.experiences.length > 0 ? (
          <section style={{ marginBottom: "20px" }}>
            <SectionTitle accent={accent}>Expériences professionnelles</SectionTitle>
            {data.experiences.map((experience, index) => (
              <div
                key={experience.id}
                style={{ marginBottom: index === data.experiences.length - 1 ? 0 : "14px" }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: "10px",
                  }}
                >
                  <div style={{ fontSize: "13.5px", fontWeight: 700, color: INK }}>
                    {experience.position}
                  </div>
                  <div style={{ fontSize: "11px", color: INK_MUTED, whiteSpace: "nowrap" }}>
                    {formatPeriod(experience.startDate, experience.endDate, experience.current)}
                  </div>
                </div>
                <div style={{ fontSize: "12px", fontWeight: 600, color: accent.hex, marginTop: "2px" }}>
                  {experience.company}
                  {experience.city ? (
                    <span style={{ color: INK_MUTED, fontWeight: 400 }}> · {experience.city}</span>
                  ) : null}
                </div>
                <Bullets text={experience.description} />
              </div>
            ))}
          </section>
        ) : null}

        {data.education.length > 0 ? (
          <section style={{ marginBottom: "20px" }}>
            <SectionTitle accent={accent}>Formation</SectionTitle>
            {data.education.map((item, index) => (
              <div
                key={item.id}
                style={{ marginBottom: index === data.education.length - 1 ? 0 : "12px" }}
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
                  <div style={{ fontSize: "11px", color: INK_MUTED, whiteSpace: "nowrap" }}>
                    {formatPeriod(item.startDate, item.endDate, false)}
                  </div>
                </div>
                <div style={{ fontSize: "12px", fontWeight: 600, color: accent.hex, marginTop: "2px" }}>
                  {item.school}
                  {item.city ? (
                    <span style={{ color: INK_MUTED, fontWeight: 400 }}> · {item.city}</span>
                  ) : null}
                </div>
                <Bullets text={item.description} />
              </div>
            ))}
          </section>
        ) : null}

        {data.certifications.length > 0 ? (
          <section>
            <SectionTitle accent={accent}>Certifications</SectionTitle>
            {data.certifications.map((certification) => (
              <div
                key={certification.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "10px",
                  marginBottom: "6px",
                }}
              >
                <div style={{ fontSize: "12px", color: INK }}>
                  <strong style={{ fontWeight: 700 }}>{certification.name}</strong>
                  {certification.issuer ? (
                    <span style={{ color: INK_MUTED }}> — {certification.issuer}</span>
                  ) : null}
                </div>
                {certification.year ? (
                  <div style={{ fontSize: "11px", color: accent.hex, fontWeight: 600 }}>
                    {certification.year}
                  </div>
                ) : null}
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}
