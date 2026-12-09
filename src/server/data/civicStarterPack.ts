/**
 * CIVIC EDUCATION STARTER PACK (batch 258): the curated YouTube Civic Education
 * lesson library for Civic Education, mirroring
 * the commercial starter pack (batch 247). Harvested from YouTube and
 * validated live (every video id checked through YouTube's oEmbed endpoint,
 * dead links dropped). The videos serve BOTH sides of the family: offered by WAEC and NECO. The TOS console imports these in
 * one tap (dry-run first, then write); nothing here is written to Firestore
 * until an admin confirms.
 */

import { StarterVideo } from './mathStarterPack';

export const CIVIC_STARTER_PACK_SUBJECTS = ['Civic Education'] as const;

export const CIVIC_STARTER_PACKS: Record<string, StarterVideo[]> = {
  // Civic Education: 39 videos, 13 topics
  'Civic Education': [
    // Citizenship and civic duties
    { videoId: 'bsK6LugbGTc', topic: 'Citizenship and civic duties', description: 'Goals of Citizenship Education (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'lw_G0AHaEXI', topic: 'Citizenship and civic duties', description: 'Duties and Obligations of Citizens (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: '9atJj_Ua_3o', topic: 'Citizenship and civic duties', description: 'Importance of Citizenship Education (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Democracy and the rule of law
    { videoId: 'IatuClXOZmU', topic: 'Democracy and the rule of law', description: 'Representative Democracy (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'oKLiZEgDSEc', topic: 'Democracy and the rule of law', description: 'The Major Pillars of Democracy (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'cZKd6BFXllQ', topic: 'Democracy and the rule of law', description: 'Democracy and National Development (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'fWh0eD3SO2s', topic: 'Democracy and the rule of law', description: 'Democracy and The Rule of Law (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: '9Flt9lkN9Dc', topic: 'Democracy and the rule of law', description: 'Constitutional Democracy (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Human rights
    { videoId: 'nh2BXpAq11s', topic: 'Human rights', description: 'Universal Declaration of Human Rights (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'oO83Me44-co', topic: 'Human rights', description: 'Human Rights (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'BgTaGMrZhOM', topic: 'Human rights', description: 'Characteristics and Categories of Human Rights (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'R-VR3daHYcg', topic: 'Human rights', description: 'Human Rights II (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Contemporary social issues
    { videoId: 'jLlNAnfV0OE', topic: 'Contemporary social issues', description: 'Fuel Subsidy (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: '-cO8GNTaGqE', topic: 'Contemporary social issues', description: 'Concept of Youth Empowerment (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // National consciousness, unity and culture
    { videoId: '_9zf66PGYcY', topic: 'National consciousness, unity and culture', description: 'Culture (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'EwGeC2aCKfs', topic: 'National consciousness, unity and culture', description: 'National Consciousness, Integrity and Unity (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Employment and work
    { videoId: '6B_3uunwULE', topic: 'Employment and work', description: 'Employment (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'bOqbDU0JIck', topic: 'Employment and work', description: 'Types of Employment (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Political participation and apathy
    { videoId: 'FpAL1MmXdRQ', topic: 'Political participation and apathy', description: 'Danger of Political Apathy (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'aNyVSxoTofI', topic: 'Political participation and apathy', description: 'Popular Participation (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'FudL10yCEGw', topic: 'Political participation and apathy', description: '- Fighting Political Apathy (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'T-ltWQQDJ3A', topic: 'Political participation and apathy', description: 'Popular Participation (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Drugs, health and social issues
    { videoId: '4i4cXCWfw3A', topic: 'Drugs, health and social issues', description: 'Drug Use and Abuse (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'yzo1B2uXoDU', topic: 'Drugs, health and social issues', description: 'Human Trafficking (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'gH4-U0M4FKA', topic: 'Drugs, health and social issues', description: 'HIV/AIDS (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Relationships and family life
    { videoId: '0I3XsjY4mkE', topic: 'Relationships and family life', description: 'Responsible Parenthood (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: '5sr-WAJIh0Y', topic: 'Relationships and family life', description: 'Relationships- Interpersonal (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: '5Ah0_8vdoxg', topic: 'Relationships and family life', description: 'Relationship- Inter-Communal (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Traffic regulations and safety
    { videoId: 'aLrKpWnsTA8', topic: 'Traffic regulations and safety', description: 'Traffic regulations (SS2, JAMB Tutorial ,WAEC,NECO, Post UTME ,NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'Pa7lEYtrN9Y', topic: 'Traffic regulations and safety', description: 'Traffic Regulations II (SS 2, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Public service and civil society
    { videoId: 'PVpG6Qzsnps', topic: 'Public service and civil society', description: 'Public Service (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'q1cXFqhDmAc', topic: 'Public service and civil society', description: 'Civil Society (SS 3, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB)', examTypes: ['WAEC', 'NECO'] },
    // Values, attitudes and behaviour
    { videoId: '0NLDywTOz2U', topic: 'Values, attitudes and behaviour', description: 'Values (SS 1, JAMB Tutorial, WAEC, NECO, Post-UTME, NABTEB}', examTypes: ['WAEC', 'NECO'] },
    // Past questions and likely questions
    { videoId: '0W7kGRUYzsA', topic: 'Past questions and likely questions', description: '40 Likely 2027 WAEC Civic Education Questions & Answers | Exam Prep', examTypes: ['WAEC', 'NECO'] },
    { videoId: '9D2RCBa0zYw', topic: 'Past questions and likely questions', description: 'WAEC GCE 2026 Civic Education Likely Theory Questions & Answers', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'u8ZKUOAWtsE', topic: 'Past questions and likely questions', description: '40 WAEC GCE Most Likely Civic Education Questions | Based on WAEC Syllabus', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'IJ1VyLxaJB4', topic: 'Past questions and likely questions', description: '40 Likely WAEC/GCE Civic Education Theory Questions & Answers', examTypes: ['WAEC', 'NECO'] },
    { videoId: '1Xi4OU6VIeA', topic: 'Past questions and likely questions', description: '40 Likely WAEC 2026 Civic Education Questions & Solutions', examTypes: ['WAEC', 'NECO'] },
    { videoId: 'C7CTH46z6p8', topic: 'Past questions and likely questions', description: 'GCE 2026 Civic Education Exam Questions Solved', examTypes: ['WAEC', 'NECO'] },
  ],
};
