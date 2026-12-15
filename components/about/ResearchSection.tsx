import styles from "../AboutClient.module.css"

export default function ResearchSection({ html }: { html: string }) {
  return (
    <section
      id="about-research"
      data-about-section="research"
      className={styles.section}
      aria-label="研究内容"
    >
      <h2 className={styles.sectionTitle}>
        <span aria-hidden="true">03</span> 研究身份
      </h2>
      <div className={styles.prose} dangerouslySetInnerHTML={{ __html: html }} />
    </section>
  )
}
