/**
 * WAEC/NECO TOPIC MAP (batch 977): the reviewed draft topic map for all 33
 * WAEC/NECO subjects, straight from the draft page the owner reviewed
 * (wajo.ai/d/bea9594f-4a3e-4e73-80a5-665e1263b6f4). Each subject carries its
 * syllabus sections and the topic list under each; the MCQ seed route reads
 * the flat topic list per subject, so every topic gets its own question set
 * and the topic list decides subject depth. Department headers (Science,
 * Commercial, Arts, General) are display-only and carry no topics. The doc
 * carried a few repeated topic names (Geography names Economic-activities
 * topics twice); the first occurrence wins and the total reflects that.
 */
export interface WaecNecoSection { label: string; topics: string[]; }

export const WAECNECO_TOPIC_MAP: Record<string, WaecNecoSection[]> = {
  'Further Mathematics': [
    { label: 'Pure Mathematics', topics: ['Sets', 'Surds', 'Binary Operations', 'Logical Reasoning', 'Functions', 'Polynomial Functions', 'Rational Functions', 'Indices and Logarithmic Functions', 'Permutation and Combinations', 'Binomial Theorem', 'Sequences and Series', 'Matrices and Linear Transformation', 'Trigonometry', 'Co-ordinate Geometry', 'Differentiation', 'Integration'] },
    { label: 'Statistics and Probability', topics: ['Statistics', 'Probability'] },
    { label: 'Vectors and Mechanics', topics: ['Vectors', 'Statics', 'Dynamics'] },
    { label: 'Units', topics: ['Length', 'Area', 'Capacity', 'Mass', 'Currencies'] },
  ],
  'Physics': [
    { label: 'Interaction of Matter, Space & Time', topics: ['Concepts of Matter', 'Fundamental and Derived Quantities and Units', 'Position, Distance and Displacement', 'Mass and Weight', 'Time', 'Fluid at Rest', 'Motion', 'Speed and Velocity', 'Rectilinear Acceleration', 'Scalars and Vectors', 'Equilibrium of Forces', 'Simple Harmonic Motion', 'Newton\'s Laws of Motion'] },
    { label: 'Energy', topics: ['Mechanical and Heat: Energy', 'Work, Energy and Power', 'Heat Energy'] },
    { label: 'Waves', topics: ['Production and Propagation of Waves', 'Types of Waves', 'Properties of Waves', 'Light Waves', 'Electromagnetic Waves', 'Sound Waves'] },
    { label: 'Fields', topics: ['Description Property of Fields', 'Gravitational Field', 'Electric Field', 'Magnetic Field', 'Electromagnetic Field', 'Simple A.C. Circuits'] },
    { label: 'Atomic and Nuclear Physics', topics: ['Structure of the Atom', 'Structure of the Nucleus', 'Wave-particle Paradox'] },
    { label: 'Harmonised Topics for Short Structured Questions for All Member Countries', topics: ['Derived Quantities and Dimensional Analysis', 'Projectile Motion', 'Satellites and Rockets', 'Elastic Properties of Solid', 'Thermal Conductivity', 'Fibre Optics', 'Introduction to Laser', 'Magnetic Materials', 'Electrical Conduction Through Materials (electronic)', 'Structure of Matter'] },
  ],
  'Chemistry': [
    { label: 'Section A (all candidates)', topics: ['Introduction to Chemistry', 'Structure of the Atom', 'Standard Separation Techniques for Mixtures', 'Periodic Chemistry', 'Chemical Bonds', 'Stoichiometry and Chemical Reactions', 'States of Matter', 'Energy and Energy Changes', 'Acids, Bases and Salts', 'Solubility of Substances', 'Chemical Kinetics and Equilibrium System', 'Redox Reactions', 'Chemistry of Carbon Compounds', 'Chemistry, Industry and the Environment', 'Basic Biochemistry and Synthetic Polymers'] },
    { label: 'Practicals', topics: ['General Skills and Principles', 'Quantitative Analysis', 'Qualitative Analysis'] },
    { label: '', topics: ['(Ghana-only section left out.)'] },
  ],
  'Biology': [
    { label: 'Concept of Living', topics: ['Classification', 'Organization of Life', 'Forms in Which Living Cells Exist', 'Cell', 'The Cell and Its Environment', 'Properties and Functions of the Living Cell', 'Tissues and Supporting Systems', 'Transport System', 'Respiratory System', 'Excretory Systems and Mechanisms', 'Regulation of Internal Environment (homeostasis)', 'Hormonal Coordination', 'Nervous Coordination', 'Sense Organs', 'Reproductive System'] },
    { label: 'Plant and Animal Nutrition', topics: ['Plant Nutrition', 'Animal Nutrition'] },
    { label: 'Basic Ecological Concepts', topics: ['Ecosystem', 'Ecological Factors', 'Simple Measurement of Ecological Factors', 'Food Webs and Trophic Levels', 'Ecological Management', 'Ecology of Population', 'Microorganisms: Man and Health'] },
    { label: 'Conservation of Natural Resources', topics: ['Resources to Be Conserved: Soil, Water, Wildlife, Forest and Minerals', 'Ways of Ensuring Conservation'] },
    { label: 'Variation in Population', topics: ['Morphological Variations in the Physical Appearance of Individuals', 'Physiological Variations'] },
    { label: 'Biology of Heredity (genetics)', topics: ['Genetic Terminologies', 'Transmission and Expression of Characteristics in Organisms', 'Chromosomes: the Basis of Heredity', 'Probability in Genetics (hybrid Formation)', 'Linkage, Sex Determination and Sex-linked Characters', 'Application of the Principles of Heredity'] },
    { label: 'Adaptation for Survival and Evolution', topics: ['Behavioural Adaptations in Social Animals', 'Evolution'] },
    { label: '', topics: ['(Ghana-only section left out.)'] },
  ],
  'Agricultural Science': [
    { label: 'Basic Concepts', topics: ['Meaning and Importance of Agriculture', 'Problems of Agricultural Development and Possible Solutions', 'Meaning and Differences Between Subsistence and Commercial Agriculture', 'Roles of Government in Agricultural Development', 'Role of Non-governmental Organizations in Agricultural Development', 'Agricultural Laws and Reforms'] },
    { label: 'Agricultural Ecology', topics: ['Meaning and Importance of Agricultural Ecology', 'Land and Its Uses', 'Factors Affecting Land Availability for Agricultural Purposes', 'Agro-allied Industries and the Relationship Between Agriculture and Industry', 'Environmental Factors Affecting Crop and Animal Distribution and Production', 'Rock Formation', 'Soil Formation and Profile Development', 'Types, Composition and Properties of Soil', 'Plant Nutrients and Nutrient Cycle', 'Irrigation', 'Drainage', 'Agricultural Pollution'] },
    { label: 'Agricultural Engineering/mechanization', topics: ['Simple Farm Tools', 'Farm Machinery and Implements', 'Maintenance Practices and Precautionary Measures', 'Agricultural Mechanization', 'Prospects of Agricultural Mechanization', 'Farm Power', 'Farm Surveying', 'Farm Planning', 'Principles of Farmstead Planning'] },
    { label: 'Crop Production', topics: ['Classification of Crops', 'Husbandry of Selected Crops', 'Pasture and Forage Crops', 'Crop Improvement'] },
    { label: 'Forestry', topics: ['Forest Management', 'Agro-forestry Practices in West Africa'] },
    { label: 'Ornamental Plants', topics: ['Meaning and Importance of Ornamental Plants', 'Common Types of Ornamental Plants', 'Settings and Location for Planting Ornamental Plants', 'Methods of Cultivating Ornamental Plants', 'Maintenance of Ornamental Plants'] },
    { label: 'Crop Protection', topics: ['Diseases of Crops', 'Pests of Crops', 'Weeds'] },
    { label: 'Animal Production', topics: ['Types and Classification of Farm Animals', 'Anatomy and Physiology of Farm Animals', 'Animal Reproduction', 'Environmental Physiology', 'Livestock Management', 'Animal Nutrition', 'Rangeland and Pasture Management', 'Animal Improvement', 'Animal Health Management', 'Aquaculture', 'Apiculture or Bee Keeping'] },
    { label: 'Agricultural Economics and Extension', topics: ['Basic Economic Principles', 'Factors of Production', 'Principles of Demand', 'Principles of Supply', 'Implications of Demand and Supply for Agricultural Production', 'Functions of a Farm Manager', 'Problems Faced by Farm Managers', 'Agricultural Finance', 'Classes of Farm Credit', 'Capital Market', 'Farm Records and Accounts', 'Marketing of Agricultural Produce', 'Agricultural Insurance', 'Agricultural Extension'] },
    { label: 'Practical Agricultural Science', topics: ['Agricultural Ecology', 'Agricultural Engineering/mechanization', 'Crop Production', 'Animal Production'] },
  ],
  'Geography': [
    { label: 'Elements of Practical and Physical Geography', topics: ['Map Work', 'Principles of Elementary Surveying', 'Geographic Information System (GIS)', 'Statistical Maps and Diagrams', 'Elements of Physical Geography', 'Hydrosphere', 'Rocks', 'Tectonic Processes', 'Denudational Processes', 'Weather and Climate', 'Climate Elements', 'Climate Classification', 'Climate Change', 'Vegetation', 'Soil', 'Environmental Resources', 'Environmental Problems/Hazards', 'Environmental Conservation'] },
    { label: 'Economic and Human Geography', topics: ['World Population', 'Settlement', 'Transportation', 'Industry', 'Trade', 'Tourism'] },
    { label: 'Regional Geography of Nigeria', topics: ['Nigeria on Broad Outline', 'Physical Setting', 'Population', 'Resources', 'Agriculture', 'Communication', 'Issues on Development and Environmental Concerns', 'ECOWAS', 'Geo-political Issues'] },
    { label: 'Regional Geography of Africa', topics: ['Africa on Broad Outline', 'Irrigation Agriculture', 'Plantation Agriculture', 'Oil Production', 'Lumbering', 'Gold Mining', 'Copper Mining'] },
    { label: '', topics: ['(Regional sections for Ghana, Sierra Leone, Liberia and Senegambia left out.)'] },
  ],
  'Technical Drawing': [
    { label: 'Plane Geometry', topics: ['Drawing Materials and Equipment, Types of Drawing and Applications', 'Lines, Lettering and Dimensioning', 'Division of Lines and Its Applications', 'Scales and Their Uses', 'Angles', 'Triangles, Quadrilaterals and Other Polygons', 'Circles', 'Tangents and Tangency', 'Inscribed, Circumscribed and Escribed Figures', 'Similar Figures and Areas', 'Loci'] },
    { label: 'Solid Geometry', topics: ['Lines in Space and Planes', 'Pictorial Drawing: Isometric, Oblique, Perspective', 'Orthographic Projection', 'Auxiliary Projections', 'Sectional Views and True Shapes', 'Development of Surfaces', 'Intersection/Interpenetration'] },
    { label: 'Symbols and Conventions', topics: ['Symbols and Conventions Used in Plane and Solid Geometry'] },
    { label: 'Building Drawing (alternative, Part I)', topics: ['Freehand Sketching and Identification of Building Tools', 'Foundations and Floors', 'Openings: Windows, Doors and Arches', 'Stairs and Staircases', 'Roofs', 'Constructional Details of Parts of Buildings', 'Working Drawings of Buildings', 'Building Materials, Freehand Sketching, Symbols and Conventions'] },
    { label: 'Mechanical Drawing (alternative, Part II)', topics: ['Freehand Sketching and Identification of Mechanical Tools', 'Dimensioning', 'Screw Threads, Fasteners and Locking Devices', 'Sectioning', 'Pictorial Drawing', 'Working and Assembly Drawing', 'Symbols, Conventions and Abbreviations'] },
    { label: '', topics: ['(Ghana-only vector geometry left out.)'] },
  ],
  'Food and Nutrition': [
    { label: 'Nutrition and Health', topics: ['Introduction to Foods and Nutrition', 'Careers Associated with Foods and Nutrition', 'Basic Food Nutrients', 'Meal Management'] },
    { label: 'Food Laboratory and Equipment', topics: ['The Kitchen', 'Kitchen Equipment and Tools', 'Safety in the Kitchen', 'Sanitation in the Kitchen'] },
    { label: 'Food Commodities', topics: ['Animal and Animal Products', 'Cereals/grains', 'Fruits and Vegetables', 'Legumes and Oily Seeds', 'Fats and Oils', 'Starchy Roots and Plantains'] },
    { label: 'Food Storage and Preservation', topics: ['Food Spoilage', 'Food Preservation', 'Food Storage'] },
    { label: 'Food Preparation', topics: ['Principles Underlying Cooking', 'Methods of Cooking', 'Transfer of Heat', 'Cooking Terms', 'Food Additives', 'Flour Cookery and Confectionery'] },
    { label: 'Beverages', topics: ['Classification of Beverages', 'Importance of Beverages', 'Principles Underlining the Preparation of Beverages'] },
    { label: 'Convenience Foods', topics: ['Types of Convenience Foods', 'Selection and Uses of Convenience Foods', 'Advantages and Disadvantages of Using Convenience Foods', 'Preparation of Dishes Using Convenience Foods'] },
    { label: 'Rechauffé (leftover) Foods', topics: ['Explanation', 'Importance of Using Leftover Goods', 'Rules/guidelines for Using Leftover Foods', 'Rechauffé Dishes'] },
    { label: 'Festive Dishes/Special Occasion Dishes', topics: ['Occasions for Festive Dishes', 'Types of Festive Dishes/Special Occasion Dishes', 'Preparation of Festive Dishes/Special Occasion Dishes'] },
    { label: 'Art of Entertaining', topics: ['Entertainment', 'Table Setting and Etiquette', 'Meal Service Style'] },
    { label: 'Experimental Cookery', topics: ['Research into Local Dishes and Drinks', 'Experiments'] },
    { label: 'Consumer Education', topics: ['Consumer Education', 'Food Budgeting', 'Food Purchasing'] },
    { label: 'Self Employment', topics: ['Setting Up and Managing a Catering Enterprise', 'Work Ethics', 'Packaging'] },
  ],
  'Economics': [
    { label: '', topics: ['Definition and Scope of Economics', 'Factors of Production', 'Types and Basic Features of Economic Systems', 'Basic Tools of Economic Analysis', 'Demand', 'Supply', 'Theory of Consumer Behaviour', 'Theory of Price Determination', 'Theory of Production', 'Theory of Cost and Revenue', 'Market Structures', 'Business Organizations', 'Distributive Trade', 'Population and Labour Market', 'Agriculture', 'Industrialization', 'National Income', 'Money and Inflation', 'Financial Institutions', 'Public Finance', 'Economic Development and Planning', 'International Trade and Balance of Payments', 'Economic Integration', 'International Economic Organizations', 'Major Natural Resources'] },
  ],
  'Commerce': [
    { label: '', topics: ['Introduction', 'Occupations', 'Production', 'Business Units', 'Trade Associations', 'Business Capital and Profits', 'Trade', 'Home Trade', 'Foreign Trade', 'Purchase and Sale of Goods in Home and Foreign Trade', 'Finance and Financial Institutions', 'Transport, Tourism, Communication and Warehousing', 'Advertising', 'Introduction to Marketing', 'Legal Aspects of Business', 'Government Policies Relating to Business', 'Introduction to Business Management', 'Economic Groupings'] },
  ],
  'Financial Accounting': [
    { label: '', topics: ['Introduction to Financial Accounting', 'The Accounting Equation and Double Entry Principles', 'Accounting Concepts', 'The Final Accounts of a Sole Trader/Proprietorship', 'Provisions and Reserves', 'Manufacturing Accounts', 'Control Accounts and Self-balancing Ledgers', 'Single Entry and Incomplete Records', 'Accounts of Not-for-profit Making Organizations', 'Partnership Accounts', 'Company Accounts', 'Accounting for Value Added Tax', 'Departmental and Branch Accounts', 'Public Sector Accounting', 'Information Technology in Accounting', 'Miscellaneous Accounts', 'Financial System'] },
  ],
  'Book Keeping': [
    { label: 'Introduction to Book Keeping', topics: ['Meaning of Book Keeping', 'Assets and Liabilities', 'Business Transactions', 'Classification of Accounts', 'Source Documents'] },
    { label: 'Concepts and Conventions', topics: ['Definition, Identification, and the Differences Between Concepts and Conventions'] },
    { label: 'Books of Original Entry', topics: ['Definition, Purpose, Types, Format, Uses and Preparation of Books of Original Entry'] },
    { label: 'Ledger and Principles of Double Entry', topics: ['Ledger', 'Principles of Double Entry'] },
    { label: 'Cash Book', topics: ['Meaning, Purpose, Description, Differences and Preparation'] },
    { label: 'Bank Reconciliation Statement', topics: ['Meaning and Purpose', 'Terminologies and Banking Documents', 'Causes of Differences Between Cash Book and Bank Statement Balance'] },
    { label: 'Trial Balance and Errors', topics: ['Meaning and Functions of Trial Balance', 'Rules and Preparation of Trial Balance', 'Meaning, Types, Classification of Errors', 'Correction of Errors and Preparation of Suspense Account'] },
    { label: 'Financial Statements of Sole Proprietorship', topics: ['Trading Account', 'Profit and Loss Account', 'Balance Sheet'] },
    { label: 'Adjustments to Financial Statements', topics: ['Adjustment for Prepayments, Accruals, Depreciation, Bad and Doubtful Debts', 'Meaning and Methods of Depreciation (Straight Line and Reducing Balance)'] },
    { label: 'Control Accounts', topics: ['Meaning and Preparation of Sales Ledger and Purchases Ledger Control Accounts'] },
    { label: 'Single Entry and Incomplete Records', topics: ['Meaning, Limitations and Preparation of Final Accounts from Incomplete Records'] },
    { label: 'Accounts of Not-for-profit Making Organizations', topics: ['Purpose, Content and Preparation of Receipts and Payments Accounts, Income and Expenditure Account'] },
    { label: 'Manufacturing Accounts', topics: ['Meaning, Purpose and Terminologies', 'Preparation of Manufacturing, Trading, Profit and Loss Accounts'] },
    { label: 'Partnership Accounts', topics: ['Meaning and Terms', 'Partnership Deed, Drawings, Interest on Capital, Interest on Drawings', 'Preparation of Capital and Current Accounts, Profit and Loss and Appropriation Account and Balance Sheet', 'Admission of New Partners and Goodwill Account'] },
    { label: 'Joint Venture Accounts', topics: ['Differences Between Joint Venture and Partnership'] },
    { label: 'Departmental and Branch Accounts', topics: ['Importance and Differences', 'Preparation of Departmental and Simple Branch Accounts'] },
    { label: 'Introduction to Company Accounts', topics: ['Formation and Terminologies', 'Preparation of Simple Financial Statements'] },
    { label: 'Interpretation of Accounts', topics: ['Purpose and Computation of Ratios', 'Net Profit Margin', 'Stock Turnover', 'Quick Ratio', 'Acid Test Ratio', 'Gross Profit Margin', 'Return on Capital Employed'] },
    { label: 'Purchase of Business', topics: ['Reasons, Terminologies and Preparation of Accounts Related to Purchase and Sale of Business'] },
    { label: 'Consignment Accounts', topics: ['Terminologies and Preparation of Simple Consignment Accounts'] },
    { label: 'Hire Purchase', topics: ['Meaning and Preparation of Accounts in the Seller\'s and Hirer\'s Books'] },
    { label: 'Contract Accounts', topics: ['Preparation of Contract Accounts'] },
    { label: 'Cooperative Accounts', topics: ['Meaning and Objectives of Cooperative Societies'] },
  ],
  'Marketing': [
    { label: '', topics: ['Introduction to Marketing', 'Marketing Concepts', 'Marketing Mix and Marketing Environment', 'Products', 'Markets', 'Consumer and Organizational Behaviour', 'Marketing Planning and Research', 'Pricing', 'Advertising', 'Sales Promotion', 'Merchandising', 'Distribution', 'Transportation', 'Warehousing', 'Market Unions and Facilitators', 'International Marketing', 'ICT in Marketing', 'Entrepreneurship in Marketing'] },
  ],
  'Office Practice': [
    { label: 'The Office', topics: ['Definition of the Office', 'Functions of the Office', 'Layout of the Office', 'Principles of Office Organization', 'Office Procedures', 'Sections of the Office'] },
    { label: 'Departments in an Organization', topics: ['List of Departments in an Organization', 'Functions of Each Department in an Organization', 'Organizational Chart'] },
    { label: 'Office Equipment', topics: ['Meaning of Office Equipment', 'Types of Office Equipment', 'Uses of Office Equipment', 'Care of Office Equipment'] },
    { label: 'The Reception', topics: ['Meaning of the Reception', 'Duties of the Receptionist', 'Documents Handled by a Receptionist', 'Qualities of a Receptionist', 'Procedures for Handling Telephone Calls'] },
    { label: 'Office Documents', topics: ['Meaning of Office Documents', 'Types of Office Documents', 'Uses of Office Documents', 'Preparation of Office Documents'] },
    { label: 'Office Correspondence', topics: ['Meaning of Office Correspondence', 'Types of Office Correspondence'] },
    { label: 'Mail', topics: ['Types of Mail', 'Classification of Mail', 'Procedures for Handling Incoming and Outgoing Mail'] },
    { label: 'Filing', topics: ['Definition of Filing', 'Systems of Filing', 'Classifications of Filing', 'Purposes of Filing', 'Steps Involved in Filing', 'Filing Equipment'] },
    { label: 'Communication', topics: ['Definition of Communication', 'Importance of Communication', 'Types of Communication', 'Methods/Media of Communication', 'Communication Service Providers'] },
    { label: 'Meetings', topics: ['Definition of Meeting', 'Purpose of Meeting', 'Types of Meeting', 'Procedure for Conducting a Meeting', 'Meeting Terminologies', 'Roles of the Chairman/Secretary', 'Writing the Minutes'] },
    { label: 'Report Writing', topics: ['Meaning of Report', 'Types of Report (formal)', 'Parts of a Report', 'Importance of Report Writing'] },
    { label: 'Information', topics: ['Definition of Information', 'Types of Information', 'Uses of Information', 'Sources of Information', 'Storage of Information', 'Qualities of Good Information'] },
  ],
  'Government': [
    { label: 'Section A: Elements of Government', topics: ['Elements of Government: Meaning and Scope of the Subject Matter (Government)', 'Basic Concepts and Principles of Government', 'Constitutions', 'Organs of Government', 'State Structure and Characteristics of Government', 'Citizenship', 'Political Parties and Party Systems', 'Pressure Groups, Public Opinion and Mass Media', 'The Electoral Systems, Processes and Electoral Management Body', 'Public/Civil Service Administration'] },
    { label: 'Section B: Political and Constitutional Developments in West Africa and International Relations', topics: ['Political and Constitutional Developments in West Africa and International Relations: Pre-colonial Political System of Nigeria', 'Colonial Administration', 'Nationalism in Nigeria', 'Constitutional Developments in Nigeria', 'Development of Major Political Parties in Nigeria', 'Military Rule in Nigeria', 'Federal/Unitary Systems of Government in West Africa', 'Foreign Policies of Nigeria', 'International Organizations'] },
  ],
  'Literature in English': [
    { label: 'Categories (set texts)', topics: ['African Prose', 'Non-African Prose', 'Shakespearean Text', 'African Drama', 'Non-African Drama', 'African Poetry', 'Non-African Poetry'] },
    { label: 'African Poetry (2026-2030 set)', topics: ['Once Upon a Time by Gabriel Okara', 'New Tongue by Elizabeth L.A. Kamara', 'Night by Wole Soyinka', 'Not My Business by Niyi Osundare', 'Hearty Garlands by S.O.H. Afriyie-Vidza', 'The Breast of the Sea by Syl Cheney-Coker'] },
    { label: 'Non-African Poetry (2026-2030 set)', topics: ['She Walks in Beauty by Lord Byron', 'The Nun\'s Priest\'s Tale (shortened) by Geoffrey Chaucer', 'Digging by Seamus Heaney', 'Still I Rise by Maya Angelou', 'The Telephone Call by Fleur Adcock', 'The Stone by Wilfrid Wilson Gibson'] },
  ],
  'Christian Religious Studies': [
    { label: 'Section A: Themes from the Old Testament', topics: ['Themes from the Old Testament: The Sovereignty of God', 'Leadership Roles', 'Parental Responsibility', 'Consequences of Saul\'s Disobedience', 'Submission to the Will of God', 'Making Decisions', 'Supremacy of God', 'Greed and Its Effects', 'Religious Reforms', 'Concern for One\'s Nation', 'Faith in God', 'Nature of God'] },
    { label: 'Section B: Themes from the Synoptic Gospels and the Acts of the Apostles', topics: ['Themes from the Synoptic Gospels and the Acts of the Apostles: Baptism and Temptation of Jesus', 'The Call and Demands of Discipleship', 'Jesus\' Teaching on Forgiveness', 'The Trials of Jesus', 'The Crucifixion, Burial and Resurrection of Jesus', 'Fellowship in the Early Church', 'The Holy Spirit and the Mission to the Gentiles', 'Opposition to the Gospel Message'] },
    { label: 'Section C: Themes from Selected Epistles', topics: ['Themes from Selected Epistles: The Epistles of James', 'The Epistle of 1 Peter'] },
  ],
  'Islamic Religious Studies': [
    { label: 'Tarikh (Historical Development of Islam)', topics: ['The Jahiliyyah: Arabia Before Islam', 'The Life of Prophet Muhammad (S.A.W.)', 'The Khulafā\'ur-Rāshidīn (The Rightly-Guided Caliphs): Abu-Bakr Ibn Abī Quhhāfah, \'Umar Ibn Al-Khattāb, \'Uthmān Ibn \'Affān and \'Ali Ibn Abī Tālib', 'Islam in West Africa'] },
    { label: 'Qur\'an', topics: ['Revelation of the Qur\'an', 'Preservation of the Qur\'an', 'Importance of the Qur\'an', 'Reading (Arabic Text or Transliteration), Memorization, Meaning of the Suwar and Lessons Learnt (Identification, Explanation, Interpretation, Application)', 'Moral Lessons from the Qur\'an'] },
    { label: 'Hadith', topics: ['Reading (in Either the Arabic Text or Transliteration)'] },
    { label: 'Tawhid and Fiqh (Islamic Theology and Jurisprudence)', topics: ['Iman (Faith)', 'Shirk (Associating Partners with Allah)', 'Taharah (Purification)', 'Salat', 'Sawm (Fasting)', 'Zakat (Charity)', 'Hajj (Pilgrimage)', 'Shari\'ah', 'Nikah (Marriage)', 'Talaq (Divorce)'] },
  ],
  'History': [
    { label: 'West Africa and the Wider World from Earliest Times to 2000', topics: ['Historiography and Historical Skills', 'Trans-Saharan Trade', 'Islam in West Africa', 'European Contact with West Africa', 'Trans-Atlantic Slave Trade', 'Christian Missionary Activities in West Africa', 'The Scramble for and Partition of West Africa', 'Colonial Rule in West Africa', 'Problems of Independent West African States', 'West Africa and International Organizations'] },
    { label: 'Nigeria', topics: ['Section A: Nigeria from Earliest Times to 1800', 'Section B: Nigeria in the 19th Century', 'Section C: Nigeria from 1900 to 2000'] },
  ],
  'Visual Arts': [
    { label: '', topics: ['The Rationale for Visual Arts', 'Basic Drawing Tools, Equipment and Materials', 'Basic Design and Composition', 'Printmaking/Printing', 'Lettering', 'Prehistoric Art', 'Ancient Art', 'Greek, Renaissance, Oriental and Oceanic Art', 'African Art', 'Art in National Development', 'Art Appreciation and Modern Art', 'Entrepreneurship', 'Professional Ethics', 'Museum and Gallery Studies'] },
  ],
  'Music': [
    { label: 'Theory and Composition', topics: ['Rudiments of Music', 'Elementary Harmony', 'Composition', 'Form and Analysis', 'Prepared Set Works as Recommended for Each Year'] },
    { label: 'Aural Tests', topics: ['Rhythmic Dictation', 'Melody Writing', 'Writing the Upper or Lower Part of a Two-part Phrase', 'Chords', 'Cadences', 'Modulations', 'Identification and Description of Themes'] },
    { label: 'History and Literature', topics: ['Traditional Musicians and Composers', 'Popular Musicians', 'Contemporary Art Musicians', 'Western Composers', 'Black Music in the Diaspora'] },
    { label: 'Traditional and Contemporary African Music', topics: ['The Role of Music in Traditional African Society', 'Musical Instruments', 'General Characteristics', 'Categories and Types', 'Relationship of Music to Other Arts', 'List of Traditional Dances to Be Studied'] },
    { label: 'Performance Test', topics: ['Performance', 'Voice', 'Technical Exercises', 'Singing at Sight', 'Violin', 'Piano', 'Wind Instruments'] },
  ],
  'English Language': [
    { label: 'Lexis and Structure (Paper 1)', topics: ['Lexis: idioms and fixed expressions, vocabulary in context', 'Structural elements of English: grammar, sentence patterns, tenses, concord'] },
    { label: 'Essay Writing, Comprehension and Summary (Paper 2)', topics: ['Essay writing: narrative, descriptive, argumentative, expository, letters', 'Comprehension passages', 'Summary writing'] },
    { label: 'Oral English (Paper 3)', topics: ['Consonants and vowels', 'Stress, intonation and rhymes', 'Emphatic stress and phonetic transcription'] },
  ],
  'Mathematics': [
    { label: 'Number and Numeration', topics: ['Number Bases', 'Modular Arithmetic', 'Fractions, Decimals and Approximations', 'Indices', 'Logarithms', 'Sequence and Series', 'Sets', 'Logical Reasoning', 'Positive and Negative Integers, Rational Numbers', 'Surds (Radicals)', 'Matrices and Determinants', 'Ratio, Proportions and Rates', 'Percentages', 'Financial Arithmetic', 'Variation'] },
    { label: 'Algebraic Processes', topics: ['Algebraic Expressions', 'Simple Operations on Algebraic Expressions', 'Solution of Linear Equations', 'Change of Subject of a Formula/Relation', 'Quadratic Equations', 'Graphs of Linear and Quadratic Functions', 'Linear Inequalities', 'Algebraic Fractions', 'Functions and Relations'] },
    { label: 'Mensuration', topics: ['Lengths and Perimeters', 'Areas', 'Volumes'] },
    { label: 'Plane Geometry', topics: ['Angles', 'Angles and Intercepts on Parallel Lines', 'Triangles and Polygons', 'Circles', 'Construction', 'Loci'] },
    { label: 'Coordinate Geometry of Straight Lines', topics: ['Concept of the X-y Plane', 'Coordinates of Points on the X-y Plane'] },
    { label: 'Trigonometry', topics: ['Sine, Cosine and Tangent of an Angle', 'Angles of Elevation and Depression', 'Bearings'] },
    { label: 'Introductory Calculus', topics: ['Differentiation of Algebraic Functions', 'Integration of Simple Algebraic Functions'] },
    { label: 'Statistics and Probability', topics: ['Statistics', 'Probability'] },
    { label: 'Vectors and Transformation', topics: ['Vectors in a Plane', 'Transformation in the Cartesian Plane'] },
    { label: 'Units', topics: ['Length', 'Area', 'Capacity', 'Mass', 'Currencies'] },
  ],
  'Civic Education': [
    { label: 'Section A: National Ethics, Discipline, Rights, and Obligations', topics: ['National Ethics, Discipline, Rights, and Obligations: Values', 'Citizenship and Nationalism', 'Human Rights', 'Law and Order', 'Responsible Parenthood', 'Traffic Regulations', 'Inter-personal Relationships'] },
    { label: 'Section B: Emerging Issues in the Society', topics: ['Emerging Issues in the Society: Cultism', 'Drugs and Drug Abuse', 'Human Trafficking', 'HIV/AIDS', 'Youth Empowerment'] },
    { label: 'Section C: Governmental System and Processes', topics: ['Governmental System and Processes: Structure and Functions of Government', 'Democracy, Rule of Law and National Development', 'Political Apathy', 'Civil Society and Popular Participation', 'Public Service in Democracy'] },
  ],
  'French': [
    { label: 'Paper 1', topics: ['Section A: Comprehension', 'Section B: Structure'] },
    { label: 'Paper 3', topics: ['Listening Comprehension', 'Reading', 'Conversation'] },
    { label: 'Language content', topics: ['Structure', 'Parts of Speech (Grammatical Categories)', 'Articles (Definite, Indefinite, Partitive', 'Gender and Number Where Applicable)', 'Verbs', 'Nouns', 'Pronouns', 'Adjectives', 'Adverbs', 'Negatives', 'Conjunctions in Common Use', 'Prepositions', 'Sentence Patterns', 'Voice', 'Direct Speech/Reported Speech', 'Compound and Complex Sentences', 'Idiomatic Expressions and Proverbs', 'Forms of Writing (Formal/Informal)', 'Context and Meaning', 'Common Figures of Speech', 'Structures of Major Acte de Parole'] },
  ],
  'Hausa': [
    { label: 'Language', topics: ['Sound System (Tsarin Sauti)', 'Grammar (Nahawu)'] },
    { label: 'Section B: Literature', topics: ['Literature: Oral Literature', 'Written Literature'] },
    { label: 'Section C: Culture', topics: ['Culture: Greeting', 'Tarbiyya', 'Hospitality (Karimci)', 'Family (Iyali)', 'Traditional Beliefs and Practices', 'Traditional Occupations (Sana\'o\'i in Gargajiya)', 'Traditional Medicine (Magungunan Gargajiya)', 'Traditional Authority and Office Holding (Sarautun Gargajiya)', 'Forms of Traditional Recreation (Wasannin Dandali)'] },
  ],
  'Igbo': [
    { label: 'Section A: Essay', topics: ['Essay: Part I: Composition/Letter Writing', 'Part II: Sound System', 'Part III: Grammar'] },
    { label: 'Section B: Literature', topics: ['Literature: Part I: Oral Literature', 'Part II: Written Literature'] },
    { label: 'Section C: Culture', topics: ['Culture: Customs (Omenala)', 'Institutions (Ewumewu)'] },
  ],
  'Yoruba': [
    { label: 'Section A: Language', topics: ['Language: Composition', 'Sound System', 'Grammar'] },
    { label: 'Section B: Literature', topics: ['Literature: Oral Literature (Prose, Poetry, Drama)', 'Written Literature (Prose, Poetry, Drama)'] },
    { label: 'Section C: Culture', topics: ['Culture: Customs', 'Institutions'] },
    { label: 'Selected Texts 2026-2030', topics: ['Language', 'Oral Literature', 'Written Literature'] },
  ],
  'Arabic': [
    { label: 'Paper 1', topics: ['Objective: Comprehension of Arabic Passages', 'Translation, Arabic to English and English to Arabic', 'Grammar: Nahw and Sarf, Sentence Construction, Verb Conjugations, Noun Declensions'] },
    { label: 'Paper 2', topics: ['Theory: Composition: Essay on One of Four Given Topics', 'Literature: The Four Major Periods of Arabic Literature'] },
    { label: 'Paper 3', topics: ['Oral: Pronunciation and Conversation', 'Listening Comprehension', 'Recitation of Quranic Verses and Hadiths'] },
    { label: '', topics: ['(Compiled from secondary syllabus guides', 'WAEC\'s official Arabic page was unreachable.)'] },
  ],
  'Home Management': [
    { label: 'Principle of Management', topics: ['Definition of Home Management', 'Careers in Home Management', 'The Management Process', 'Application of Process to Specific Tasks', 'Motivations for Home Management', 'Family Resources', 'Decision-making', 'Management of Time and Energy'] },
    { label: 'Family Living', topics: ['The Family', 'Courtship and Marriage', 'Parenthood', 'Feeding the Family'] },
    { label: 'Clothing the Family', topics: ['Clothing', 'Household Linen', 'Textiles', 'Fabric Construction', 'Planning a Wardrobe', 'Maintenance of Clothing'] },
    { label: 'Housing the Family', topics: ['Family House', 'Choosing a Family House', 'Setting Up a Home', 'Home Improvement/Interior Decoration', 'Utilities in the Home', 'Simple Home Maintenance and Repairs', 'Safety Measures in the Home'] },
    { label: 'Wealth Creation and Management', topics: ['Creativity and Entrepreneurship', 'Money Management', 'Wealth Creation', 'Capital Market Investment'] },
    { label: 'Consumer Education', topics: ['Definition and Importance of Consumer Education', 'Rights and Responsibilities of a Consumer', 'Consumer Information', 'Consumer Legislation and Agencies', 'Principles of Consumer Education', 'Consumer Agents', 'Environmental-friendly Consumption Practice', 'Purchasing Practices'] },
  ],
  'Computer Studies': [
    { label: 'Computer Evolution', topics: ['Computing Devices I (Pre-computing Age to the 19th Century)', 'Computing Devices II (20th Century to Date)'] },
    { label: 'Fundamentals of Computing', topics: ['Overview of Computing Systems', 'Characteristics of Computers', 'Differences Between Hardware and Software', 'Data and Information: Definition and Examples'] },
    { label: 'Computer Ethics and Human Issues', topics: ['Computer Ethics', 'Legal Issues'] },
    { label: 'Computer Hardware', topics: ['Input Devices', 'Output Devices: Definition and Examples'] },
    { label: 'Computer Software', topics: ['Computer Software'] },
    { label: 'Computer Application', topics: ['Word Processing', 'Features of Word Processing Programs in General', 'Features of MS Word', 'Further Operations in MS Word', 'Spreadsheet', 'Arithmetic Calculations Using Formula and Built-in Function', 'Additional Operation in Excel', 'Database', 'Graphics', 'Presentation Package', 'PowerPoint Operation'] },
    { label: 'Managing Computer Files', topics: ['Definition of Some Terms', 'Types of the Data Item', 'File Structure Organization (Data Item, Record, File, Database)', 'Types of File Organization', 'Methods of Accessing Files', 'File Classification', 'Criteria for Classifying Files', 'Basic Operation of Computer Files', 'Effect of File Insecurity', 'Causes of Data Loss', 'Methods of File Security', 'Differences Between Computer Files and Manual Files', 'Advantages and Disadvantages of Computer Files'] },
    { label: 'Basic Computer Operations', topics: ['Booting and Shutting Down Process', 'Identification of Features on a Desktop', 'Steps Involved in How a Computer Converts Data to Required Information (Input-Process-Output)', 'Factors Affecting the Speed of Data Transfer'] },
    { label: 'Information and Communication Technology (ICT)', topics: ['What the ICT Acronym Stands For', 'Types of ICT', 'Examples of Broadcasting', 'Examples of Telecommunication', 'Examples of Data Networks', 'Examples of Information Systems', 'Application Areas of ICT', 'ICT-based Gadgets and Their Operations', 'Definition of the Internet and Some Internet Terms', 'Types of Internet Browsers', 'Features of Internet Browsers', 'Types of Internet Services', 'Definition of Electronic Mail', 'E-mail Services', 'Networking', 'Protocol', 'Uses/Benefits of WWW', 'Difference Between E-mail and Website Address', 'Software for Web Development', 'Cables and Connectors'] },
    { label: 'Developing Problem-solving Skills', topics: ['Programming Language (PL)', 'High-level Languages', 'Algorithm and Flowchart', 'Basic Programming', 'Built-in Functions in BASIC'] },
    { label: 'Systems Development Cycle', topics: ['Definition of the System Development Cycle', 'Description of the System Development Cycle', 'Stages in the System Development Cycle', 'Description of Each Stage', 'Diagram of a System Development Cycle'] },
    { label: 'Program Development Cycle', topics: ['Definition of the Program', 'Characteristics of a Good Program', 'Precautions in Developing a Program', 'Steps Involved in Program Development', 'Description of Each of the Stages'] },
  ],
  'Data Processing': [
    { label: 'Information Age', topics: ['History of Computers', 'Data and Information'] },
    { label: 'Basic Computing', topics: ['Classification of Computers', 'Application of ICT in Everyday Life', 'Components of Computers'] },
    { label: 'Information Processing', topics: ['The Art of Information Processing'] },
    { label: 'Information Transmission', topics: ['Process of Information Transmission', 'Medium of Information Transmission', 'Networking', 'Internet'] },
    { label: 'Tools for Processing Information', topics: ['Operating System', 'Word Processing', 'Spreadsheet', 'Database Management System', 'Presentation Package', 'Web Design Packages', 'Graphic Packages'] },
    { label: 'Computer Maintenance, Ethics and Human Issues', topics: ['Maintenance of Computer', 'Computer Ethics', 'Safety Measures', 'Career Opportunities in Data Processing', 'Computer Virus'] },
    { label: 'Data Management', topics: ['Relational Model', 'File Organization', 'Database Security', 'Parallel and Distributed Databases'] },
  ],
  'Physical Education': [
    { label: 'History and Development of Health Education', topics: ['Meaning and Setting for Health Education'] },
    { label: 'Human Anatomy and Physiology', topics: ['Cells and Tissues of the Human Body', 'Sense Organs', 'Systems of the Body', 'Posture and Postural Defects'] },
    { label: 'Personal Health', topics: ['Meaning and Importance of Physical Health', 'Personal Hygiene', 'Promotion and Maintenance of Health', 'Health Screening', 'Dental Health Education'] },
    { label: 'Community Health', topics: ['Community Health Services', 'School Health Programme', 'Family Health', 'Ageing and Death Education', 'Epidemiology and Vital Statistics'] },
    { label: 'Environmental Health', topics: ['Housing', 'Water Supply', 'Waste Disposal', 'Pollution', 'Industrial Occupation', 'Pests and Vectors Control'] },
    { label: 'Nutrition and Food Nutrients', topics: ['Nutrition', 'Balanced/Adequate Diets', 'Factors Influencing Feeding Habits/Choice of Foods', 'Water', 'Nutritional Processes: Ingestion, Digestion, Absorption, Assimilation, Metabolism and Defecation/Ejection', 'Beverages', 'Diet for Different Groups of People', 'Food Hygiene, Preservation and Storage'] },
    { label: 'Safety Education and First Aid', topics: ['First Aid'] },
    { label: 'Drug, Alcohol and Tobacco Education', topics: ['Drug Education', 'Behaviour Altering Chemicals'] },
    { label: 'Communicable and Non-communicable Diseases', topics: ['Diseases', 'Communicable Diseases'] },
    { label: 'Family Life and Human Sexuality Education', topics: ['Human Reproduction', 'Human Sexuality Education', 'Family and Family Member Roles', 'Family Life Challenges: Widowhood, Single Parenthood, Pre-marital and Extra-marital Affairs, In-laws Etc', 'Family Planning and Safe Motherhood', 'Population Education'] },
    { label: 'Emotional and Social Health', topics: ['Interrelationship', 'Attributes', 'Mental Health'] },
    { label: 'Consumer Health Education', topics: ['Consumer Health Products and Services', 'Laws Protecting the Consumer', 'Factors Influencing Choice of Consumer Products (Authenticity, Cost, Availability, Accessibility, Advertisement)', 'Consumer Healthcare Services', 'Quacks and Quackery: Meaning and Types', 'Health Insurance and Advertisement of Health Products and Services'] },
  ],
};

/** The 33 real subjects in review order (department headers excluded). */
export const WAECNECO_SUBJECTS: string[] = Object.keys(WAECNECO_TOPIC_MAP);

/** Flat topic list for one subject, in map order. */
export const waecNecoTopicsFor = (subject: string): string[] =>
  (WAECNECO_TOPIC_MAP[subject] ?? []).flatMap((s) => s.topics);

/** Total topics across the map, for the console read-out. */
export const WAECNECO_TOPIC_TOTAL = WAECNECO_SUBJECTS.reduce((n, s) => n + waecNecoTopicsFor(s).length, 0);
