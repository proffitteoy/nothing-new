import Image from "next/image"
import styles from "../AboutClient.module.css"

export default function WebsiteSection({ html, coverImage }: { html: string; coverImage: string }) {
  return (
    <section
      id="about-website"
      data-about-section="website"
      className={styles.section}
      aria-labelledby="about-website-title"
    >
      <h2 id="about-website-title" className="sr-only">
        网站介绍
      </h2>
      <div className={styles.cover}>
        <Image
          src={coverImage}
          alt="网站介绍封面"
          fill
          loading="eager"
          sizes="(max-width: 767px) 100vw, (max-width: 1250px) 75vw, 918px"
          className={styles.coverImage}
        />
      </div>
      <div className={styles.prose} dangerouslySetInnerHTML={{ __html: html }} />
    </section>
  )
}
